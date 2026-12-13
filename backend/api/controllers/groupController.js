// Handles CRUD requests for groups.
'use strict';

var Group = require('../../models/group');
const SMTCTag = require('../../models/tag');
const mongoose = require('../../database').mongoose;
const AsnInfo = require('../../models/asnInfo');
const _ = require('lodash');
var tags = require('../../shared/tags');
const Report = require('../../models/report');
const eventRouter = require('../sockets/event-router');
const { saveFile, deleteFile, getUploadDir } = require('../utils/fileStorage');
const { MAX_ATTACHMENT_COUNT, MAX_ATTACHMENT_SIZE } = require('../../config/models/groupConfigs');
const path = require('path');
const { canViewIncident, canModifyIncidentWithScope } = require('../../access/incidentAccess');
const { clearGroupFromReports } = require('../utils/reportGroupActions');
const {
  applyIncidentTimeBounds,
  loadIncidentTimeReports,
  manualTimeFlagsForCreate,
} = require('../utils/incidentDuration');

// The server sets these fields. The client cannot write them directly.
const SERVER_MANAGED_TIME_FIELDS = [
  'incidentDurationMs',
  'incidentDurationSeconds',
  'incidentStartedAtManual',
  'incidentEndedAtManual',
];

exports.group_attachment_download = async (req, res) => {
  const filename = req.params.filename;
  if (!filename || path.basename(filename) !== filename) {
    return res.status(400).send('Invalid attachment path.');
  }

  const publicPath = `/incidents/uploads/${filename}`;

  try {
    const groups = await Group.find({
      'comments.attachments.path': publicPath,
    });

    const accessibleGroup = groups.find((group) =>
      canViewIncident(
        req.incidentAccess.user,
        group,
        req.incidentAccess.ledTeamIds
      )
    );

    if (!accessibleGroup) return res.sendStatus(404);

    const attachment = accessibleGroup.comments
      .flatMap((comment) => comment.attachments || [])
      .find((item) => item.path === publicPath);

    if (!attachment) return res.sendStatus(404);

    const uploadRoot = path.resolve(getUploadDir());
    const serverPath = path.resolve(uploadRoot, filename);
    if (!serverPath.startsWith(`${uploadRoot}${path.sep}`)) {
      return res.status(400).send('Invalid attachment storage path.');
    }

    return res.sendFile(serverPath, (err) => {
      if (!err || res.headersSent) return;
      return res.sendStatus(err.statusCode || 404);
    });
  } catch (err) {
    return res
      .status(err.status || 500)
      .send(err.message || 'Unable to download attachment.');
  }
};

exports.group_create = (req, res) => {
  const body = _.omit(req.body, SERVER_MANAGED_TIME_FIELDS);
  body.creator = req.user;
  Object.assign(body, manualTimeFlagsForCreate(body));
  Group.create(body, (err, group) => {
    if (err) {
      res.status(err.status).send(err.message);
    } else {
      

      eventRouter.publish('groups:create', group).then(() => {
        res.status(200).send(group);
      });
    }
  });
};

// lean option means only return name and id
exports.group_all_groups = (req, res) => {
  const projection = req.query.lean === "true" ? 'title closed escalated idnum impactedAsns' : '';
  const accessFilter = req.incidentAccess && req.incidentAccess.filter;
  const filter = accessFilter && Object.keys(accessFilter).length > 0
    ? { $and: [{ public: true }, accessFilter] }
    : { public: true };

  Group.find(filter, projection, {}, (err, groups) => {
    if (err) res.status(err.status).send(err.message);
    else res.status(200).send(groups);
  });
};

// Every incident's id/title and impacted ASNs, for the table-header dropdown lists.
// Skips deleted (not public) incidents, like the incidents list.
exports.group_filter_options = (req, res) => {
  const accessFilter = req.incidentAccess && req.incidentAccess.filter;
  const filter = accessFilter && Object.keys(accessFilter).length > 0
    ? { $and: [{ public: true }, accessFilter] }
    : { public: true };
  Group.find(filter, 'title idnum impactedAsns', {}, (err, groups) => {
    if (err) return res.status(err.status || 500).send(err.message);
    const asns = new Set();
    groups.forEach((g) => (g.impactedAsns || []).forEach((a) => a && asns.add(a)));
    res.status(200).json({
      incidents: groups.map((g) => ({ idnum: g.idnum, title: g.title })),
      asns: Array.from(asns),
    });
  });
};

exports.group_groups = (req, res) => {
  // Read query string parameters
  const groupData = parseQueryData(req.query);
  const defaultSort = '-storedAt'
  const sortByKey = req.query?.sortBy || ""

  const sortTable = {
    'mostReports': '-reportsLength',
    'leastReports': 'reportsLength',
    'mostComments': '-commentsLength',
    'leastComments': 'commentsLength',
    'descStartDate': '-incidentStartedAt',
    'ascStartDate': 'incidentStartedAt',
    'descEndDate': '-incidentEndedAt',
    'ascEndDate': 'incidentEndedAt',
    'descId': '-idnum',
    'ascId': 'idnum',
    'descTitle': '-title',
    'ascTitle': 'title',
    'descAsn': '-impactedAsns',
    'ascAsn': 'impactedAsns',
    'descReports': '-reportsLength',
    'ascReports': 'reportsLength',
  }
  const sortBy = Object.prototype.hasOwnProperty.call(sortTable, sortByKey)
    ? sortTable[sortByKey]
    : defaultSort
  const computedSort = {
    descTableStatus: { field: 'tableStatus', direction: -1 },
    ascTableStatus: { field: 'tableStatus', direction: 1 },
    descAssigned: { field: 'assignedTo', direction: -1 },
    ascAssigned: { field: 'assignedTo', direction: 1 },
    descDpc: { field: 'directPopulationCoverageScore', direction: -1 },
    ascDpc: { field: 'directPopulationCoverageScore', direction: 1 },
    descIpc: { field: 'indirectPopulationCoverageScore', direction: -1 },
    ascIpc: { field: 'indirectPopulationCoverageScore', direction: 1 },
  }[sortByKey];

  // Use paginated find
  Group.queryGroups(
    groupData,
    req.query.page,
    {
      sort: sortBy,
      computedSort,
      populate: [
        { path: 'creator', select: 'username' },
        { path: 'assignedTo', select: 'username' },
      ],
      accessFilter: req.incidentAccess && req.incidentAccess.filter,
    },
    async (err, groups) => {
      if (err) {
        res.status(err.status).send(err.message);
        return;
      }

      try {
        const enrichedResults = await addPopulationCoverageToGroups(groups.results || []);
        const withSources = await addReportSourcesToGroups(enrichedResults);
        res.status(200).send({
          ...groups,
          results: withSources,
        });
      } catch (coverageErr) {
        console.error('Error enriching groups with population coverage:', coverageErr);
        res.status(200).send(groups);
      }
    }
  );
};

exports.group_details = (req, res) => {
  var referer = req.headers.referer || '';
  Group.findById(req.params._id)
    .populate({ path: 'creator', select: 'username' })
    .populate({ path: 'assignedTo', select: 'username' })
    .exec(async (err, group) => {
      if (err) {
        res.status(err.status).send(err.message);
      } else if (!group) {
        res.sendStatus(404);
      } else {
        if (
          !(referer.split('/')[referer.split('/').length - 1] === 'reports')
        ) {
          
        }
        try {
          const [enrichedGroup] = await addPopulationCoverageToGroups([group]);
          res.status(200).send(enrichedGroup);
        } catch (coverageErr) {
          console.error('Error enriching group with population coverage:', coverageErr);
          res.status(200).send(group);
        }
      }
    });
};

// Update a Group
exports.group_update = async (req, res) => {
  try {
    const group = await Group.findById(req.params._id);
    if (!group) return res.sendStatus(404);

    const getTimeOrNull = (v) => {
      if (!v) return null;
      const d = v instanceof Date ? v : new Date(v);
      const t = d.getTime();
      return Number.isNaN(t) ? null : t;
    };

    const prevStartTs = getTimeOrNull(group.incidentStartedAt);
    const prevEndTs   = getTimeOrNull(group.incidentEndedAt);

    const safeBody = _.omit(req.body, ['creator', ...SERVER_MANAGED_TIME_FIELDS]);
    _.extend(group, safeBody);

    // A time the user changes becomes a manual time. The automatic calculation
    // from member alerts then does not change it. To go back to the calculated
    // time, the client sends incidentStartedAtManual / incidentEndedAtManual = false.
    const updateManualFlag = (flag, prevTs, newTs) => {
      if (req.body[flag] === false) group[flag] = false;
      else if (newTs !== prevTs) group[flag] = true;
    };
    updateManualFlag('incidentStartedAtManual', prevStartTs, getTimeOrNull(group.incidentStartedAt));
    updateManualFlag('incidentEndedAtManual', prevEndTs, getTimeOrNull(group.incidentEndedAt));

    // Fill the times that are not manual from the member alerts, and set the duration.
    const reports = await loadIncidentTimeReports(group._reports);
    applyIncidentTimeBounds(group, reports);

    const saved = await group.save();
    if (!saved) {
      return res.sendStatus(404);
    }

    await eventRouter.publish('groups:update', {
      ids: group._id,
      update: group,   
    });

    return res.status(200).send(group);
  } catch (err) {
    console.error('Error in group_update:', err);
    return res
      .status(err.status || 500)
      .send(err.message || 'Error updating group');
  }
};

// exports.group_update = (req, res, next) => {
//   // Find group to update
//   Group.findById(req.params._id, (err, group) => {
//     if (err) return res.status(err.status).send(err.message);
//     if (!group) return res.sendStatus(404);
//     // Update the actual values

//     group = _.extend(group, _.omit(req.body, 'creator'));
//     // Save group
//     group.save(function (err, numberAffected) {
//       if (err) {
//         res.status(err.status).send(err.message);
//       } else if (!numberAffected) {
//         res.sendStatus(404);
//       } else {
        
//         eventRouter.publish('groups:update', { ids: group._id, update: group }).then(() => {
//           res.status(200).send(group);
//         });
//       }
//     });
//   });
// };

// Delete selected groups
exports.group_selected_delete = async (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);

  try {
    const groups = await Group.find({ _id: { $in: req.body.ids } });
    if (groups.length === 0) return res.sendStatus(200);

    for (const group of groups) {
      await deleteGroupAndUnlinkReports(group);
    }

    return res.sendStatus(200);
  } catch (err) {
    return res.status(err.status || 500).send(err.message);
  }
};

exports.group_tags_add = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, function (err, groups) {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    var remaining = groups.length;
    groups.forEach(function (group) {
      group.addSMTCTag(req.body.smtcTag, (err) => {
        if (err && !res.headersSent) {
          res.status(500).send(err.message);
          return;
        }
        // Save group
        group.save(function (err, numberAffected) {
          if (err) {
            res.status(err.status).send(err.message);
          } else if (!numberAffected) {
            res.sendStatus(404);
          } else {
            
            res.sendStatus(200);
          }
        });
      });
    });
  });
};

exports.group_tags_update = async (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  if (!Array.isArray(req.body.tags)) {
    return res.status(400).send('Tags must be provided as a list.');
  }

  try {
    const tagIds = [...new Set(req.body.tags.map((id) => String(id)))];
    if (tagIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).send('One or more tag ids are invalid.');
    }

    const existingTagCount = await SMTCTag.countDocuments({
      _id: { $in: tagIds },
    });
    if (existingTagCount !== tagIds.length) {
      return res.status(400).send('One or more selected tags no longer exist.');
    }

    const groups = req.incidents || await Group.find({
      _id: { $in: req.body.ids },
    });

    await Promise.all(groups.map((group) => {
      group.smtcTags = tagIds;
      return group.save();
    }));

    await eventRouter.publish('groups:update', {
      ids: req.body.ids,
      update: { smtcTags: tagIds },
    });

    return res.sendStatus(200);
  } catch (err) {
    return res
      .status(err.status || 500)
      .send(err.message || 'Unable to update incident tags.');
  }
};

exports.group_tags_remove = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, function (err, groups) {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    groups.forEach(function (group) {
      group.removeSMTCTag(req.body.smtcTag, (err) => {
        if (err && !res.headersSent) {
          res.send(500, err.message);
          return;
        }
        // Save group
        group.save(function (err, numberAffected) {
          if (err) {
            res.status(err.status).send(err.message);
          } else if (!numberAffected) {
            res.sendStatus(404);
          } else {
            
            res.sendStatus(200);
          }
        });
      });
    });
  });
};

// Escalate selected groups
exports.group_escalated_update = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, (err, groups) => {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    let remaining = groups.length;
    groups.forEach((group) => {
      // Mark each report as escalated to catch it in model
      group.setEscalated(req.body.escalated);
      group.save((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message);
          return;
        }
        if (--remaining === 0) {
          eventRouter.publish('groups:update', { ids: req.body.ids, update: { escalated: group.escalated } }).then(() => {
            return res.sendStatus(200)
          });
        }
      });
    });
  });
};
// assign users to selected groups
exports.group_assigned_update = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, (err, groups) => {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    let remaining = groups.length;
    groups.forEach((group) => {
      // Mark each report as escalated to catch it in model
      group.setAssigned(req.body.assignedTo);
      group.save((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message);
          return;
        }
        if (--remaining === 0) {
          eventRouter.publish('groups:update', { ids: group._id, update: { assignedTo: group.assignedTo } }).then(() => {
            return res.status(200).send(group);
          });
        }
      });
    });
  });
};
// Change name of selected groups
exports.group_title_update = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, (err, groups) => {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    let remaining = groups.length;
    groups.forEach((group) => {
      // Mark each report as escalated to catch it in model
      group.title = req.body.title;
      group.save((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message);
          return;
        }
        if (--remaining === 0) {
          eventRouter.publish('groups:update', { ids: req.body.ids, update: { title: group.title } }).then(() => {
            return res.sendStatus(200)
          });
        }
      });
    });
  });
};

// change locationName for selected groups
exports.group_locationName_update = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, (err, groups) => {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    let remaining = groups.length;
    groups.forEach((group) => {
      // Mark each report as escalated to catch it in model
      group.locationName = req.body.locationName;
      group.save((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message);
          return;
        }
        if (--remaining === 0) {
          eventRouter.publish('groups:update', { ids: req.body.ids, update: { locationName: group.locationName } }).then(() => {
            return res.sendStatus(200)
          });
        }
      });
    });
  });
};

// Update group closed
exports.group_closed_update = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, (err, groups) => {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    let remaining = groups.length;
    groups.forEach((group) => {
      // Mark each report as escalated to catch it in model
      group.closed = req.body.closed;
      group.save((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message);
          return;
        }
        if (--remaining === 0) {
          eventRouter.publish('groups:update', { ids: req.body.ids, update: { closed: group.closed } }).then(() => {
            return res.sendStatus(200)
          });
        }
      });
    });
  });
};




// Update group closed
exports.group_public_update = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, (err, groups) => {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    let remaining = groups.length;
    groups.forEach((group) => {
      // Mark each report as escalated to catch it in model
      group.public = req.body.public;
      group.save((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message);
          return;
        }
        if (--remaining === 0) {
          eventRouter.publish('groups:update', { ids: req.body.ids, update: { public: group.public } }).then(() => {
            return res.sendStatus(200)
          });
        }
      });
    });
  });
};


// Update group notes
exports.group_notes_update = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, (err, groups) => {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    let remaining = groups.length;
    groups.forEach((group) => {
      // Mark each report as escalated to catch it in model
      group.notes = req.body.notes;
      group.save((err) => {
        if (err) {
          if (!res.headersSent) res.status(err.status).send(err.message);
          return;
        }
        if (--remaining === 0) {
          eventRouter.publish('groups:update', { ids: req.body.ids, update: { note: group.notes } }).then(() => {
            return res.sendStatus(200)
          });
        }
      });
    });
  });
};

// add group comment
exports.group_comment_add = async (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  
  // parse from multipart/form-data
  const groupIds = req.body.ids;
  const comment = req.body.comment;
  const attachments = req.files;
  const savedPaths = [];
  
  try {

    const groups = await Group.find({_id: {$in: groupIds}});
    if (!groups.length) { return res.status(404).send('Group not found.'); }

    // Upload attachments if any
    if (!validateAttachments(attachments)) {
      return res.status(400).send('Bad Request. Invalid Attachments.');

    } else if (attachments.length) {
      
      comment.attachments = [];

      for (const attachment of attachments) {
        const savedPath = await saveFile(attachment.buffer, attachment.originalname);

        if (savedPath) {
          savedPaths.push(savedPath);

          const publicRefPath = `/incidents/uploads/${path.basename(savedPath)}`;

          comment.attachments.push({
            fileName: attachment.originalname,
            path: publicRefPath, // relative path for frontend href
            serverPath: savedPath, // actual server storage path
            mimeType: attachment.mimetype,
            fileSize: attachment.size,
          });

        }
      }
    }

    // save comments
    let remaining = groups.length;
    let eventPublished = false;

    for (const group of groups) {
      group.comments.push(comment);
      group.save(async (err) => {
        if (err) {
          await Promise.all(savedPaths.map(deleteFile)); // if err, remove previous uploaded files;

          if (!res.headersSent) res.status(err.status).send(err.message);

          return;
        }
        if (--remaining === 0 && !eventPublished ) {
          eventPublished = true;
          eventRouter.publish('groups:update', {
             ids: req.body.ids, 
             update: { comments: group.comments } 
            }).then(() => { return res.sendStatus(200) });
        }
      })
    }

  } catch (err) {
    console.error('[Api-Controller-group_comment_add] Failed adding comment: ', err.message);
    res.status(err.status || 500).send('Failed adding comment', err.message);
  }

};

// Update group comment
exports.group_comment_update = async (req, res) => {
  if (!req.body.ids || !req.body.ids.length){
    return res.sendStatus(200);
  }

  let groupIds, commentPayload;

  // parse from multipart/form-data
  try {
    groupIds = req.body.ids;
    commentPayload = req.body.comment;
  } catch (error) {
    return res.status(400).send('Bad Request. Invalid JSON in group or comment.');
  }

  const commentId = commentPayload._id;
  const newData = commentPayload.data;
  const attachmentsToDelete = commentPayload.attachmentsToDelete || [];
  const deletedPaths = [];
  const attachmentsToUpload = req.files;
  const savedPaths = [];

  try {
    const group = await Group.findById(groupIds[0]);
    if (!group) { return res.status(404).send('Group not found.'); };

    const comment = group.comments.id(commentId);
    if (!comment) { return res.status(404).send('Comment not found.'); };

    // Update comment content
    comment.data = newData;

    // Delete attachments from document and file system
    comment.attachments = comment.attachments.filter((att) => {
      const toDelete = attachmentsToDelete.includes(att._id.toString());
      if (toDelete) {
        deletedPaths.push(att.serverPath);
      }
      return !toDelete;      
    })

    await Promise.all(deletedPaths.map(deleteFile));

    // Upload new attachments
    const totalAttachments = comment.attachments.length + attachmentsToUpload.length;

    if (totalAttachments > MAX_ATTACHMENT_COUNT) {
      return res.status(400).send(`Bad Request. Max ${MAX_ATTACHMENT_COUNT} attachments.`);
    } else if (!validateAttachments(attachmentsToUpload)) {
      return res.status(400).send(`Bad Request. Invalid Attachments. `);
    } 

    for (const attachment of attachmentsToUpload) {

      const savedPath = await saveFile(attachment.buffer, attachment.originalname);

      if (savedPath) {
        savedPaths.push(savedPath);

        const publicRefPath = `/incidents/uploads/${path.basename(savedPath)}`;

        comment.attachments.push({
          fileName: attachment.originalname,
          path: publicRefPath, // relative path for frontend href
          serverPath: savedPath, // actual server storage path
          mimeType: attachment.mimetype,
          fileSize: attachment.size,
        });

      }
    }

    await group.save();

    await eventRouter.publish('groups:update', {
       ids: req.body.ids, 
       update: { comments: group.comments } ,
    });

    res.sendStatus(200);

  } catch (err) {
    console.error('[Api-Controller-group_comment_update] Failed updating comment: ', err.message);
    res.status(err.status || 500).send('Failed updating comment', err.message);
  }

};

// remove group comment
exports.group_comment_remove = async (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);

  const {ids, commentId} = req.body;

  if (!ids || !ids.length || !commentId) {
    return res.status(400).send('Bad Request. Misgging group id or comment id.');
  }
  
  try {
    const group = await Group.findById(ids[0]);
    if (!group) { return res.status(404).send('Group not found.'); };

    const comment = group.comments.id(commentId);
    if (!comment) { return res.status(404).send('Comment not found.'); };

    let deletedPaths = [];
    deletedPaths = comment.attachments.map(att => att.serverPath);

    await Promise.all(deletedPaths.map(deleteFile));
    await comment.remove();
    await group.save();

    await eventRouter.publish('groups:update', {
       ids: req.body.ids, 
       update: { comments: group.comments } ,
    });

    res.sendStatus(200);

  } catch (err) {
    console.error('[Api-Controller-group_comment_remove] Failed removing comment: ', err.message);
    res.status(err.status || 500).send('Failed removing comment', err.message);
  }
}

exports.group_tags_clear = (req, res) => {
  if (!req.body.ids || !req.body.ids.length) return res.sendStatus(200);
  Group.find({ _id: { $in: req.body.ids } }, function (err, groups) {
    if (err) return res.status(err.status).send(err.message);
    if (groups.length === 0) return res.sendStatus(200);
    groups.forEach(function (group) {
      group.clearSMTCTags(req.body.smtcTag, (err) => {
        if (err && !res.headersSent) {
          res.send(500, err.message);
          return;
        }
        // Save group
        group.save(function (err, numberAffected) {
          if (err) {
            res.status(err.status).send(err.message);
          } else if (!numberAffected) {
            res.sendStatus(404);
          } else {
            
            res.sendStatus(200);
          }
        });
      });
    });
  });
};

// Delete an Group
exports.group_delete = async (req, res, next) => {
  if (req.params._id === '_all') return next();

  try {
    const group = await Group.findById(req.params._id);
    if (!group) { return res.status(404).send('Group not found.'); };

    const deletedPaths = group.comments.flatMap(comment => {
      comment.attachments.map(att => att.path);
    });

    await Promise.all(deletedPaths.map(deleteFile));
    await deleteGroupAndUnlinkReports(group);
    await eventRouter.publish('groups:delete', group);
    
    res.sendStatus(200);

  } catch (err) {
    console.error('[Api-Controller-group_delete] Failed deleting group: ', err.message);
    res.status(err.status || 500).send('Failed deleting group', err.message);
  }
}
// exports.group_delete = (req, res, next) => {
//   if (req.params._id === '_all') return next();
//   Group.findById(req.params._id, (err, group) => {
//     if (err) return res.status(err.status).send(err.message);
//     if (!group) return res.sendStatus(404);
//     group.remove((err) => {
//       if (err) {
//         return res.status(err.status).send(err.message);
//       }
      

//       eventRouter.publish('groups:delete', group).then(() => {
//         res.sendStatus(200);
//       });
//     });
//   });
// };

// Delete all Groups
exports.group_all_delete = async (req, res) => {
  if (!req.permissionScope || req.permissionScope.permission !== 'edit data') {
    return res.status(403).send('Incident permissions have not been checked.');
  }
  const accessFilter = req.incidentAccess && req.incidentAccess.filter;
  try {
    const groups = await Group.find(accessFilter || {});
    if (groups.some((group) => !canModifyIncidentWithScope(req.permissionScope, group))) {
      return res.status(403).send('Your team role cannot delete one or more incidents.');
    }
    if (groups.length === 0) return res.sendStatus(200);

    for (const group of groups) {
      await deleteGroupAndUnlinkReports(group);
    }

    return res.sendStatus(200);
  } catch (err) {
    return res.status(err.status || 500).send(err.message);
  }
};

const parseQueryData = (queryString) => {
  if (!queryString) return {};
  // Filter incidents by when the outage started (incidentStartedAt), not by
  // ingest time (storedAt). Cast to Date so the Mongo comparison is correct.
  if (queryString.before)
    queryString.incidentStartedAt = { $lte: new Date(queryString.before) };
  if (queryString.after)
    queryString.incidentStartedAt = Object.assign({}, queryString.incidentStartedAt, {
      $gte: new Date(queryString.after),
    });
  let query = _.pick(queryString, Group.filterAttributes);
  if (query.tags) query.tags = tags.toArray(query.tags);
  return query;
};


const validateAttachments = (attachments) => {
    if (
      !Array.isArray(attachments) || 
      attachments.length > MAX_ATTACHMENT_COUNT ||
      attachments.some( file => typeof file.size !== 'number' || file.size > MAX_ATTACHMENT_SIZE)
    ) {
      return false;
    }

    return true;
}

async function addPopulationCoverageToGroups(groups) {
  if (!Array.isArray(groups) || groups.length === 0) return groups;
  const normalizeAsn = (asn) => (typeof asn === 'string' ? asn.trim().toLowerCase() : '');

  const allImpactedAsns = new Set();
  for (const group of groups) {
    const impactedAsns = Array.isArray(group.impactedAsns) ? group.impactedAsns : [];
    for (const asn of impactedAsns) {
      const normalizedAsn = normalizeAsn(asn);
      if (normalizedAsn.length > 0) {
        allImpactedAsns.add(normalizedAsn);
      }
    }
  }

  if (allImpactedAsns.size === 0) {
    return groups.map((group) => ({
      ...(typeof group.toObject === 'function' ? group.toObject() : group),
      directPopulationCoverageScore: null,
      indirectPopulationCoverageScore: null,
    }));
  }

  const asnDocs = await AsnInfo.find({ asn: { $in: Array.from(allImpactedAsns) } })
    .select('asn populationCoverageDirect populationCoverageIndirect')
    .lean()
    .exec();

  const asnCoverageByAsn = new Map();
  for (const doc of asnDocs) {
    asnCoverageByAsn.set(normalizeAsn(doc.asn), {
      direct: typeof doc.populationCoverageDirect === 'number' ? doc.populationCoverageDirect : null,
      indirect: typeof doc.populationCoverageIndirect === 'number' ? doc.populationCoverageIndirect : null,
    });
  }

  return groups.map((group) => {
    const normalizedGroup = typeof group.toObject === 'function' ? group.toObject() : group;
    const impactedAsns = Array.isArray(normalizedGroup.impactedAsns) ? normalizedGroup.impactedAsns : [];

    let directTotal = 0;
    let directCount = 0;
    let indirectMax = 0;
    let indirectCount = 0;
    for (const asn of impactedAsns) {
      const coverage = asnCoverageByAsn.get(normalizeAsn(asn));
      if (typeof coverage?.direct === 'number') {
        directTotal += coverage.direct;
        directCount += 1;
      }
      if (typeof coverage?.indirect === 'number') {
        indirectMax = Math.max(indirectMax, coverage.indirect);
        indirectCount += 1;
      }
    }

    return {
      ...normalizedGroup,
      directPopulationCoverageScore: directCount > 0 ?
        (directTotal > 1 ? 1 : directTotal) :
        null,
      indirectPopulationCoverageScore: indirectCount > 0 ?
        (indirectMax > 1 ? 1 : indirectMax) :
        null,
    };
  });
}

async function deleteGroupAndUnlinkReports(group) {
  const reportIds = Array.isArray(group._reports) ? group._reports : [];
  if (reportIds.length) {
    await clearGroupFromReports(reportIds);
  }

  await group.remove();
}

// Attaches the distinct set of report source medias (e.g. ['ioda','cloudflare'])
// to each group as `reportSources`, computed in a single aggregation over the
// page's group ids. Reports back-reference their incident via `_group` and
// carry their source(s) in `_media`.
async function addReportSourcesToGroups(groups) {
  if (!Array.isArray(groups) || groups.length === 0) return groups;

  const normalize = (group) =>
    typeof group.toObject === 'function' ? group.toObject() : group;

  const groupObjectIds = groups
    .map((group) => group._id)
    .filter((id) => id != null);

  if (groupObjectIds.length === 0) {
    return groups.map((group) => ({ ...normalize(group), reportSources: [] }));
  }

  const rows = await Report.aggregate([
    { $match: { _group: { $in: groupObjectIds } } },
    { $unwind: '$_media' },
    { $group: { _id: '$_group', sources: { $addToSet: '$_media' } } },
  ]);

  const sourcesByGroup = new Map();
  for (const row of rows) {
    sourcesByGroup.set(String(row._id), row.sources || []);
  }

  return groups.map((group) => {
    const normalizedGroup = normalize(group);
    return {
      ...normalizedGroup,
      reportSources: sourcesByGroup.get(String(normalizedGroup._id)) || [],
    };
  });
}
