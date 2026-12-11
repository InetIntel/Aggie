'use strict';
const express = require('express');
const router = express.Router();
const sourceController = require('../controllers/sourceController');
const User = require('../../models/user');

//User.can('edit data'
router.post('', User.can('manage sources'), sourceController.source_create);

// Get a list of all Sources
router.get('', User.can('view data'), sourceController.source_sources);

// Look up a RIPE Atlas measurement (declared before '/:_id' so it isn't read as an id)
router.get('/atlas/measurement/:id', User.can('manage sources'), sourceController.atlas_measurement_lookup);
router.get('/atlas/probe/:id', User.can('manage sources'), sourceController.atlas_probe_lookup);

// Get a Source by _id
router.get('/:_id', User.can('view data'), sourceController.source_details);

// Get the ASNs a Source has recently produced reports for (read-only summary)
router.get('/:_id/observed-asns', User.can('view data'), sourceController.source_observed_asns);

// RIPE Atlas feed data (read-only)
router.get('/:_id/atlas-runs', User.can('view data'), sourceController.source_atlas_runs);
router.get('/:_id/atlas-series', User.can('view data'), sourceController.source_atlas_series);

// Update a Source
router.put('/:_id', User.can('manage sources'), sourceController.source_update);

// Reset unread error count
router.put('/_events/:_id', User.can('manage sources'), sourceController.source_reset_errors);

// Delete a Source
router.delete('/:_id', User.can('manage sources'), sourceController.source_delete);

// Delete all sources
router.delete('/_all', User.can('manage sources'), sourceController.source_delete_all);

// Update all sources
router.put('/_all', User.can('manage sources'), sourceController.source_update_all);

module.exports = router;
