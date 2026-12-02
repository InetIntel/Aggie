import { PermissionResourceContext } from "../../../hooks/usePermission";
import { hasPermission } from "../../../utils/permissions";
// i need to refactor this...
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { InfiniteData } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { useIncidentMutations } from "../useIncidentMutations";

import {
  getGroup,
  getGroupReports,
  setGroupTags,
  setSelectedPublic,
} from "../../../api/groups";
import { Group, Groups } from "../../../api/groups/types";

import AxiosErrorCard from "../../../components/AxiosErrorCard";

import SocialMediaPost from "../../../components/SocialMediaPost";
import AggieButton from "../../../components/AggieButton";
import DropdownMenu from "../../../components/DropdownMenu";
import PlaceholderDiv from "../../../components/PlaceholderDiv";

import CreateEditIncidentForm from "../CreateEditIncidentForm";

import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faArrowLeft,
  faEllipsisH,
  faMinusCircle,
  faEdit,
  faMinus,
  faClose,
  faCaretDown,
  faFile,
  faFilePen,
  faXmark,
  faExternalLinkSquareAlt,
  faTrash,
  faFileCircleMinus,
} from "@fortawesome/free-solid-svg-icons";
import { faDotCircle, faFileLines } from "@fortawesome/free-regular-svg-icons";

import AggieSwitch from "../../../components/AggieSwitch";
import { useUpdateQueryData } from "../../../hooks/useUpdateQueryData";
import CommentTimeline from "./CommentTimeline";
import IncidentInfo from "./IncidentInfo";
import ReportFilters from "../../Reports/components/ReportsFilters";
import { useQueryParams } from "../../../hooks/useQueryParams";
import { Report, Reports, ReportQueryState } from "../../../api/reports/types";
import { useMultiSelect } from "../../../hooks/useMultiSelect";
import GroupReportListItem from "./GroupReportListItem";
import AggieCheck from "../../../components/AggieCheck";
import AggieDialog from "../../../components/AggieDialog";
import AddReportsToIncidents from "../../Reports/components/AddReportsToIncident";
import { useReportMutations } from "../../Reports/useReportMutations";
import ConfirmationDialog from "../../../components/ConfirmationDialog";

import { updateByIds } from "../../../utils/immutable";
import { TernaryOptions } from "../../../api/common";
import {
  SocketEvent,
  useSocketSubscribe,
} from "../../../hooks/WebsocketProvider";
import {
  removeReportsFromGroup,
  setReportsPinnedInGroup,
} from "../../../api/reports";
import { getSession } from "../../../api/session";
import IncidentTagsDialog from "./IncidentTagsDialog";
import IncidentReportAccessNotice from "../IncidentReportAccessNotice";

const Incident = () => {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { searchParams, getAllParams, getParam, setParams } =
    useQueryParams<ReportQueryState>();
  const { doUpdate, doSetClosed } = useIncidentMutations();
  const [deleteModal, setDeleteModal] = useState(false);
  const [isTagsOpen, setIsTagsOpen] = useState(false);

  const [removeReports, setRemoveReports] = useState(false);
  const doRemoveReportFromGroup = useMutation(removeReportsFromGroup, {
    onSuccess: () => {
      queryClient.invalidateQueries(["group"]);
      queryClient.invalidateQueries(["groups", "reports"]);
    },
  });

  // Pinning re-sorts the list server-side, so refetch rather than patch in place.
  const doSetPinned = useMutation(setReportsPinnedInGroup, {
    onSuccess: () => {
      queryClient.invalidateQueries(["groups", "reports", { groupId: id }]);
    },
  });

  const { setIrrelevance } = useReportMutations({
    key: ["groups", "reports", { groupId: id }],
  });

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [activePost, setActivePost] = useState<Report | undefined>();
  const [addReportModal, setAddReportModal] = useState(false);
  const queryData = useUpdateQueryData();
  const {
    isLoading,
    isError,
    data: group,
    error: groupError,
    refetch: incidentRefetch,
  } = useQuery(["group", id], () => getGroup(id), {
    onSuccess: (data) => { },
  });
  const { data: session } = useQuery(["session"], getSession, {
    staleTime: 50000,
  });
  const canManageTags = !!group && hasPermission(session, "edit data", group);

  const doSetTags = useMutation(setGroupTags, {
    onSuccess: (_, params) => {
      if (id) {
        queryData.update<Group>(["group", id], () => ({
          smtcTags: params.tagIds,
        }));
        queryClient.invalidateQueries(["group", id]);
      }
      setIsTagsOpen(false);
    },
  });

  const doDelete = useMutation(setSelectedPublic, {
    onSuccess: (_, params) => {
      queryData.update<Groups>(["groups"], (data) => {
        if (!params.ids) return {};
        return {
          results: updateByIds(params.ids, data.results, {
            public: params.public,
          }),
        };
      });
      if (!id) return;

      queryData.update<Group>(["group", id], (data) => {
        return {
          public: params.public,
        };
      });
    },
  });
  // Reports are loaded page-by-page and appended as the user scrolls, so the
  // panel reads as one continuous list instead of paginated chunks.
  const reportsQueryKey = [
    "groups",
    "reports",
    { groupId: id },
    "infinite",
    searchParams.toString(),
  ];
  const {
    data: groupReportPages,
    refetch: groupRefetch,
    isFetching: groupIsFetching,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading: reportsIsLoading,
    isError: reportsIsError,
    error: reportsError,
  } = useInfiniteQuery({
    queryKey: reportsQueryKey,
    queryFn: ({ pageParam = 0 }) =>
      getGroupReports({
        ...getAllParams(searchParams),
        page: pageParam,
        groupId: id,
      }),
    getNextPageParam: (lastPage, allPages) => {
      // an empty page means there is nothing left, even if total disagrees
      if (!lastPage || !lastPage.results?.length) return undefined;
      const loaded = allPages.reduce(
        (sum, page) => sum + (page?.results?.length || 0),
        0
      );
      return loaded < lastPage.total ? allPages.length : undefined;
    },
  });

  const groupReports = useMemo(() => {
    if (!groupReportPages) return undefined;
    return {
      total: groupReportPages.pages[0]?.total || 0,
      incidentReportCounts: groupReportPages.pages[0]?.incidentReportCounts,
      results: groupReportPages.pages.flatMap((page) => page?.results || []),
    };
  }, [groupReportPages]);

  // Load the next page once the sentinel at the bottom of the list scrolls in.
  const scrollContainer = useRef<HTMLDivElement | null>(null);
  const loadMore = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const node = loadMore.current;
    if (!node || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && !isFetchingNextPage) fetchNextPage();
      },
      { root: scrollContainer.current, rootMargin: "200px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, groupReports?.results.length]);

  const multiSelect = useMultiSelect({
    allItems: groupReports?.results,
    mapFn: (i) => i._id,
  });

  useEffect(() => {
    // the query key carries the filters, so changing them refetches from page 0
    document.title = `${group?.title ? group.title : "Incident"} - Aggie`;
    multiSelect.set([]);
    scrollContainer.current?.scrollTo({ top: 0 });
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }, [searchParams]);

  useEffect(() => {
    const alerts = getParam("alerts");
    const hideDuplicateASNs = getParam("hideDuplicateASNs");

    if (!alerts && !hideDuplicateASNs) return;

    setParams({
      alerts: undefined,
      hideDuplicateASNs: undefined,
    });
  }, [getParam, setParams]);

  // the paged cache the shared mutations write to no longer backs this list, so
  // patch the loaded pages here instead
  function patchLoadedReports(reportIds: string[], patch: Partial<Report>) {
    queryClient.setQueryData<InfiniteData<Reports | undefined>>(
      reportsQueryKey,
      (data) => {
        if (!data) return data;
        return {
          ...data,
          pages: data.pages.map((page) =>
            page
              ? { ...page, results: updateByIds(reportIds, page.results, patch) }
              : page
          ),
        };
      }
    );
  }

  function onSetIrrelevance(irrelevant: TernaryOptions) {
    const reportIds = multiSelect.toIdList();
    setIrrelevance.mutate(
      { reportIds, irrelevant },
      { onSuccess: () => patchLoadedReports(reportIds, { irrelevant }) }
    );
  }

  function onNewIncidentFromReports() {
    const params = new URLSearchParams({
      reports: multiSelect.selection.map((i) => i._id).join(":"),
    });

    navigate({ pathname: "/incidents/new", search: params.toString() });
  }

  const handleSocketUpdate = (message: SocketEvent) => {
    if (message.event !== "groups:update") return;
    incidentRefetch();
    groupRefetch();
  };
  useSocketSubscribe("groups:update", handleSocketUpdate);

  if (isError) {
    return <AxiosErrorCard error={groupError} />;
  }
  return (
    <PermissionResourceContext.Provider value={group || {}}>
    <section className='max-w-screen-2xl mx-auto px-4 grid grid-cols-2 pt-6 gap-6 '>
      <AddReportsToIncidents
        selection={multiSelect.selection}
        addRemove={multiSelect.addRemove}
        isOpen={addReportModal}
        queryKey={["groups", "reports", { groupId: id }]}
        onClose={() => setAddReportModal(false)}
        onSuccess={() => {
          multiSelect.set([]);
          queryClient.invalidateQueries(["groups", "reports", { groupId: id }]);
        }}
      />
      <main className='col-span-1 h-full mb-12 '>
        <div className='flex gap-1 h-min justify-between items-center'>
          <AggieButton
            variant='transparent'
            className='text-sm'
            onClick={() => navigate(-1)}
          >
            <FontAwesomeIcon icon={faArrowLeft} />
            Go Back
          </AggieButton>
          <div className='flex items-center gap-2'>
            <DropdownMenu permission="edit data"
              variant='secondary'
              className='px-2 py-1 rounded-lg bg-slate-100 dark:bg-gray-700 border border-slate-300  dark:border-slate-600'
              panelClassName='overflow-hidden right-0'
              buttonElement={<FontAwesomeIcon icon={faEllipsisH} />}
            >
              <AggieButton permission="edit data"
                className='w-full px-2 py-1 hover:bg-slate-200 dark:hover:bg-gray-600  font-medium flex gap-2 text-nowrap items-center flex-grow'
                onClick={() => setIsEditOpen(true)}
              >
                <FontAwesomeIcon icon={faEdit} />
                Edit Incident
              </AggieButton>
              {group?.closed ? (
                <AggieButton permission="edit data"
                  className={`w-full px-2 py-1 hover:bg-green-100 text-green-700  font-medium flex gap-2 text-nowrap items-center flex-grow dark:hover:bg-green-100 dark:saturate-[0.7]`}
                  onClick={() =>
                    doSetClosed.mutate(
                      {
                        ids: !!group?._id ? [group?._id] : [""],
                        closed: false,
                      },
                      {
                        onSuccess: (_, params) => {
                          // update single report
                          if (!id) return;

                          queryData.update<Group>(["group", id], (data) => {
                            return {
                              closed: params.closed,
                            };
                          });
                        },
                      }
                    )
                  }
                >
                  <FontAwesomeIcon icon={faDotCircle} />
                  Open Incident
                </AggieButton>
              ) : (
                <AggieButton permission="edit data"
                  className={`w-full px-2 py-1 hover:bg-red-100 dark:hover:bg-red-100 dark:saturate-[0.7] text-red-700  font-medium flex gap-2 text-nowrap items-center flex-grow`}
                  onClick={() =>
                    doSetClosed.mutate(
                      {
                        ids: !!group?._id ? [group?._id] : [""],
                        closed: true,
                      },
                      {
                        onSuccess: (_, params) => {
                          // update single report
                          if (!id) return;

                          queryData.update<Group>(["group", id], (data) => {
                            return {
                              closed: params.closed,
                            };
                          });
                        },
                      }
                    )
                  }
                >
                  <FontAwesomeIcon icon={faMinusCircle} />
                  Close Incident
                </AggieButton>
              )}
              <AggieButton permission="edit data"
                className={`w-full px-2 py-1 hover:bg-red-100 dark:hover:bg-red-100 dark:saturate-[0.7] text-red-700  font-medium flex gap-2 text-nowrap items-center flex-grow `}
                onClick={() => setDeleteModal(true)}
              >
                <FontAwesomeIcon icon={faTrash} />
                Permanently Delete Incident
              </AggieButton>
            </DropdownMenu>
          </div>
        </div>
        <IncidentInfo
          group={group}
          isLoading={isLoading}
          onEdit={() => setIsEditOpen(true)}
          canManageTags={canManageTags}
          onManageTags={() => {
            doSetTags.reset();
            setIsTagsOpen(true);
          }}
        />

        <CommentTimeline group={group} isLoading={isLoading} />
      </main>
      <aside className='flex flex-col gap-1 h-[90vh] sticky top-0 px-4 '>
        <div className='flex justify-between items-center'>
          <PlaceholderDiv
            as='h2'
            width='7em'
            loading={isLoading}
            className='text-lg font-medium'
          >
            <FontAwesomeIcon icon={faFileLines} size='sm' />{" "}
            {groupReports?.incidentReportCounts?.total ?? group?._reports?.length}{" "}
            {(groupReports?.incidentReportCounts?.total ?? group?._reports?.length) === 1 ? "report" : "reports"} added
          </PlaceholderDiv>
        </div>

        <IncidentReportAccessNotice counts={groupReports?.incidentReportCounts} />

        <ReportFilters
          reportCount={groupReports && groupReports.total}
          fromGroup={id}
          refetch={groupRefetch}
          isFetching={groupIsFetching && !isFetchingNextPage}
          showDedupToggle={false}
          autoEnableDedup={false}
          showPagination={false}
          defaultEntityLevelSelection={[]}
          headerElement={
            multiSelect.isActive ? (
              <AggieButton
                variant='secondary'
                className='text-xs font-medium '
                onClick={() => multiSelect.toggleActive()}
              >
                Cancel Selection
              </AggieButton>
            ) : (
              <AggieCheck
                active={multiSelect.isActive}
                onClick={() => {
                  multiSelect.toggleActive();
                  multiSelect.addRemoveAll(groupReports?.results);
                }}
              />
            )
          }
        />
        <div
          className={`px-1 flex gap-2 text-xs font-medium items-center   ${multiSelect.isActive ? "mt-2" : ""
            }`}
        >
          {multiSelect.isActive && (
            <>
              <AggieCheck
                active={multiSelect.any()}
                icon={!multiSelect.all() ? faMinus : undefined}
                onClick={() => multiSelect.addRemoveAll(groupReports?.results)}
              />
              <p>
                {multiSelect.selection.length} report{"(s)"}
              </p>
              <div className='flex rounded-lg border border-slate-300'>
                <AggieButton permission="edit data" permissionResource={{ canEdit: multiSelect.selection.every((report) => report.canEdit === true) }}
                  variant='light:rose'
                  className='rounded-l-lg'
                  disabled={!multiSelect.any() || setIrrelevance.isLoading}
                  icon={faXmark}
                  onClick={() => onSetIrrelevance("true")}
                >
                  Ignore
                </AggieButton>
                <AggieButton permission="edit data" permissionResource={{ canEdit: multiSelect.selection.every((report) => report.canEdit === true) }}
                  variant='light:green'
                  className='rounded-r-lg'
                  disabled={!multiSelect.any() || setIrrelevance.isLoading}
                  icon={faDotCircle}
                  onClick={() => onSetIrrelevance("false")}
                >
                  Investigate
                </AggieButton>
              </div>

              <div className='flex font-medium'>
                <AggieButton permission="edit data"
                  className='px-2 py-1 rounded-l-lg bg-slate-100 dark:bg-gray-700 border border-slate-300 hover:bg-slate-200 dark:hover:bg-gray-600 '
                  onClick={() => setAddReportModal(true)}
                  disabled={!multiSelect.any()}
                >
                  <FontAwesomeIcon icon={faFilePen} />
                  Move to Another Incident
                </AggieButton>
                <DropdownMenu permission="edit data"
                  variant='secondary'
                  buttonElement={
                    <FontAwesomeIcon
                      icon={faCaretDown}
                      className='ui-open:rotate-180'
                    />
                  }
                  className='px-2 py-1 rounded-r-lg border-y border-r'
                  panelClassName='right-0'
                  disabled={!multiSelect.any()}
                >
                  <AggieButton permission="create incident"
                    className='px-3 py-2 hover:bg-slate-200 dark:hover:bg-gray-600 '
                    permissionResource={{ canEdit: multiSelect.selection.every((report) => report.canEdit === true) }}
                    onClick={onNewIncidentFromReports}
                  >
                    <FontAwesomeIcon icon={faFile} />
                    Move to a New Incident
                  </AggieButton>
                  <AggieButton permission="edit data"
                    className='px-3 py-2 hover:bg-slate-200 dark:hover:bg-gray-600 text-red-800'
                    onClick={() => setRemoveReports(true)}
                  >
                    <FontAwesomeIcon icon={faFileCircleMinus} />
                    Remove Reports from Incident
                  </AggieButton>
                </DropdownMenu>
              </div>
            </>
          )}
        </div>
        <div
          ref={scrollContainer}
          className='overflow-y-auto flex flex-col rounded-lg bg-slate-50 dark:bg-gray-900 border border-slate-300 '
        >
          {reportsIsError ? (
            <AxiosErrorCard error={reportsError} />
          ) : reportsIsLoading ? (
            <p role='status' className='py-8 text-center'>Loading reports...</p>
          ) : groupReports && groupReports.total > 0 ? (
            <>
              {groupReports.results.map((report) => (
                <div
                  key={report._id}
                  onClick={() => setActivePost(report)}
                  className='cursor-pointer '
                >
                  <GroupReportListItem
                    report={report}
                    isChecked={multiSelect.exists(report)}
                    isSelectMode={multiSelect.isActive}
                    onCheckChange={() => multiSelect.addRemove(report)}
                    isPinLoading={
                      doSetPinned.isLoading &&
                      doSetPinned.variables?.reportIds.includes(report._id)
                    }
                    onTogglePin={() =>
                      id &&
                      doSetPinned.mutate({
                        reportIds: [report._id],
                        groupId: id,
                        pinned: !report.pinnedInGroupAt,
                      })
                    }
                  />
                </div>
              ))}
              <div ref={loadMore} />
              {isFetchingNextPage && (
                <p className='py-3 text-sm text-center text-slate-500 dark:text-slate-400'>
                  Loading more reports...
                </p>
              )}
            </>
          ) : (
            <div className='grid place-items-center py-8 bg-white dark:bg-gray-800 rounded-lg'>
              <p className='font-medium text-center px-3'>
                {groupReports?.incidentReportCounts?.visible === 0 &&
                groupReports.incidentReportCounts.restricted > 0
                  ? "No accessible reports."
                  : "No Reports Found"}
              </p>
            </div>
          )}
        </div>
        {activePost && (
          <section className='absolute inset-0'>
            <div
              className='absolute inset-0 bg-black/30 dark:bg-white/20'
              aria-hidden='true'
              onClick={() => setActivePost(undefined)}
            />
            <div className='absolute p-3 inset-0 h-full w-full overflow-y-auto  grid place-items-center'>
              <div className='p-3 bg-slate-50 dark:bg-gray-900 rounded-xl border border-slate-300 shadow-md max-w-md'>
                <header className='flex justify-between items-center mb-2'>
                  <h2 className='font-medium text-xl'>Preview</h2>
                  <AggieButton
                    variant='secondary'
                    icon={faClose}
                    onClick={() => setActivePost(undefined)}
                  >
                    close
                  </AggieButton>
                </header>
                <SocialMediaPost report={activePost} showMedia />
              </div>
            </div>
          </section>
        )}
      </aside>
      <AggieDialog
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        className='p-4 max-w-lg w-full'
      >
        <CreateEditIncidentForm
          group={group}
          onCancel={() => setIsEditOpen(false)}
          onSubmit={(values) =>
            doUpdate.mutate(
              { ...values, _id: group?._id },
              {
                onSuccess: () => {
                  setIsEditOpen(false);
                  queryClient.invalidateQueries(["group", id]);
                },
              }
            )
          }
          isLoading={doUpdate.isLoading}
        />
      </AggieDialog>
      <IncidentTagsDialog
        isOpen={isTagsOpen}
        selectedTagIds={group?.smtcTags || []}
        isSaving={doSetTags.isLoading}
        saveError={doSetTags.isError}
        onClose={() => setIsTagsOpen(false)}
        onSave={(tagIds) => {
          if (!group?._id) return;
          doSetTags.mutate({ groupIds: [group._id], tagIds });
        }}
      />
      <ConfirmationDialog
        isOpen={deleteModal}
        onClose={() => setDeleteModal(false)}
        onConfirm={() =>
          doDelete.mutate(
            { ids: !!group ? [group?._id] : [], public: false },
            {
              onSuccess: () => {
                setDeleteModal(false);
              },
            }
          )
        }
        disabled={doDelete.isLoading}
        title='Delete?'
        variant='warning'
        className='max-w-md w-full'
        confirmText={"Delete incident permanently?"}
        icon={faTrash}
      >
        <p className='px-4 py-2 max-w-md'>
          This will permanently delete the incident {`"${group?.title}"`}. Are
          you sure?
        </p>
      </ConfirmationDialog>

      <ConfirmationDialog
        isOpen={removeReports}
        variant='danger'
        disabled={doRemoveReportFromGroup.isLoading}
        className='w-full max-w-lg text-center'
        title={`Remove these reports from the incident?`}
        confirmText={"Remove"}
        onClose={() => setRemoveReports(false)}
        onConfirm={() =>
          id &&
          doRemoveReportFromGroup.mutate(
            {
              reportIds: multiSelect.selection.map((i) => i._id),
              groupId: { _id: id },
            },
            {
              onSuccess: () => {
                setRemoveReports(false);
              },
            }
          )
        }
      ></ConfirmationDialog>
    </section>
    </PermissionResourceContext.Provider>
  );
};

export default Incident;
