import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faArrowLeft, faPlus, faTrashCan } from "@fortawesome/free-solid-svg-icons";

import {
  addTeamMember,
  getTeam,
  removeTeamMember,
  updateTeamMemberPermissions,
  updateTeamPermissionLimits,
  updateTeamDetails,
  updateTeamStatus,
} from "../../../api/teams";
import type {
  TeamDetailResponse,
  TeamMember,
  TeamPermission,
} from "../../../api/teams/types";
import type { Session } from "../../../api/session/types";
import { searchTeamMemberCandidates } from "../../../api/users";
import AggieButton from "../../../components/AggieButton";
import AggieDialog from "../../../components/AggieDialog";
import AggieSwitch from "../../../components/AggieSwitch";
import PlaceholderDiv from "../../../components/PlaceholderDiv";
import CreateEditUserForm from "../user/CreateEditUserForm";
import CountryMultiSelect, { getCountryLabel } from "../../../components/CountryMultiSelect";
import {
  teamButtonBlue, teamButtonClass, teamButtonDanger, teamButtonIcon, teamButtonPrimary, teamCardClass, teamChipClass,
  teamEmptyClass, teamErrorClass, teamFieldClass, teamInputClass, teamLinkClass, teamMutedClass, teamTableClass,
  teamTableWrapClass, teamTdClass, teamThClass,
} from "./teamStyles";

interface IProps {
  session?: Session;
}

type TeamRole = "viewer" | "monitor" | "team_lead";
type PermissionChoice = "default" | "allow" | "deny";

const teamPermissions: Array<{
  key: TeamPermission;
  label: string;
  description: string;
}> = [
  { key: "view team kpis", label: "View team KPIs", description: "See KPI activity for this team only." },
  { key: "export kpis", label: "Export team KPIs", description: "Download this team's KPI report. Requires view access." },
  {
    key: "view data",
    label: "View team data",
    description: "View sources, reports, and incidents available to this team.",
  },
  {
    key: "edit data",
    label: "Edit team data",
    description: "Make changes to reports and incidents available to this team.",
  },
  {
    key: "manage incident access",
    label: "Manage incident access",
    description: "Set or change which teams can access an incident.",
  },
];

const teamPermissionGroups = [
  { id: "data", label: "Reports and incidents", permissions: teamPermissions.filter(({ key }) => key !== "view team kpis" && key !== "export kpis") },
  { id: "kpi", label: "KPIs and reporting", permissions: teamPermissions.filter(({ key }) => key === "view team kpis" || key === "export kpis") },
];

const sectionClass = "mt-3 max-w-3xl pb-8 text-xs leading-snug";
const backLinkClass = `${teamLinkClass} mb-2 inline-flex items-center gap-1`;
const h3Class = "text-base font-semibold leading-tight";
const statusClass = "inline-flex items-center gap-1.5 uppercase";
const legendClass = `${teamMutedClass} mb-2 text-xs font-semibold`;
const memberCellClass = `${teamTdClass} h-[66px] pb-3.5 pt-3.5`;
// pl/pr come after px in Tailwind's output, so they override the cell's px-4.
const permissionCellX = "pl-2 pr-0 first:pl-4 last:pr-4";
const permissionCellClass = `${teamTdClass} ${permissionCellX} pb-3.5 pt-3.5`;

const roleLabels: Record<TeamRole, string> = {
  viewer: "Viewer",
  monitor: "Monitor",
  team_lead: "Team Lead",
};

const roleAccess: Record<TeamRole, string> = {
  viewer: "Can view team data",
  monitor: "Can view and edit team data",
  team_lead: "Can manage members and team access",
};

const getTeamRole = (member: TeamMember): TeamRole => {
  if (member.isTeamLead || member.teamRole === "team_lead") return "team_lead";
  return member.teamRole === "monitor" ? "monitor" : "viewer";
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { response?: { data?: unknown } }).response;
    if (typeof response?.data === "string") return response.data;
  }
  if (error instanceof Error) return error.message;
  return fallback;
};

const TeamDetails = ({ session }: IProps) => {
  const params = useParams();
  const queryClient = useQueryClient();
  const [selectedUserId, setSelectedUserId] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [memberSearchQuery, setMemberSearchQuery] = useState("");
  const [selectedRole, setSelectedRole] = useState<TeamRole>("viewer");
  const [pendingRoles, setPendingRoles] = useState<Record<string, TeamRole>>({});
  const [removingUserId, setRemovingUserId] = useState<string>();
  const [pendingPermission, setPendingPermission] = useState("");
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [actionError, setActionError] = useState("");
  const [editingDetails, setEditingDetails] = useState(false);
  const [teamName, setTeamName] = useState("");
  const [teamDescription, setTeamDescription] = useState("");
  const [teamCountryCodes, setTeamCountryCodes] = useState<string[]>([]);

  const isAdmin = session?.role === "admin";
  const isGlobalTeamLead = session?.role === "team_lead";
  const isScopedTeamLead = session?.isTeamLead === true && !isAdmin && !isGlobalTeamLead;

  const { data, isLoading, isError, error } = useQuery(["teams", params.id], () => {
    if (params.id) return getTeam(params.id);
    return undefined;
  });
  const trimmedMemberSearch = memberSearch.trim();

  useEffect(() => {
    if (selectedUserId) return;
    if (trimmedMemberSearch.length < 2) {
      setMemberSearchQuery("");
      return;
    }

    const timeout = window.setTimeout(() => {
      setMemberSearchQuery(trimmedMemberSearch);
    }, 300);

    return () => window.clearTimeout(timeout);
  }, [selectedUserId, trimmedMemberSearch]);

  const {
    data: memberCandidates,
    isFetching: isSearchingMembers,
    isError: memberSearchFailed,
  } = useQuery(
    ["users", "member-candidates", memberSearchQuery],
    () => searchTeamMemberCandidates(memberSearchQuery),
    { enabled: memberSearchQuery.length >= 2 }
  );

  const saveTeam = (updatedTeam: TeamDetailResponse) => {
    queryClient.setQueryData(["teams", params.id], updatedTeam);
    queryClient.invalidateQueries(["users"]);
    queryClient.invalidateQueries(["users", "manageable"]);
    queryClient.invalidateQueries(["session"]);
    queryClient.invalidateQueries(["kpis"]);
  };

  const doAddMember = useMutation(addTeamMember, {
    onMutate: () => setActionError(""),
    onSuccess: (updatedTeam: TeamDetailResponse) => {
      saveTeam(updatedTeam);
      setSelectedUserId("");
      setMemberSearch("");
      setSelectedRole("viewer");
    },
    onError: (error) => setActionError(getErrorMessage(error, "Unable to add this member.")),
  });

  const doUpdateRole = useMutation(addTeamMember, {
    onMutate: ({ userId, role }) => {
      setActionError("");
      setPendingRoles((current) => ({
        ...current,
        [userId]: role as TeamRole,
      }));
    },
    onSuccess: saveTeam,
    onError: (error) => setActionError(getErrorMessage(error, "Unable to update this role.")),
    onSettled: (_data, _error, variables) => {
      setPendingRoles((current) => {
        const next = { ...current };
        delete next[variables.userId];
        return next;
      });
    },
  });

  const doRemoveMember = useMutation(removeTeamMember, {
    onMutate: ({ userId }) => {
      setActionError("");
      setRemovingUserId(userId);
    },
    onSuccess: saveTeam,
    onError: (error) => setActionError(getErrorMessage(error, "Unable to remove this member.")),
    onSettled: () => setRemovingUserId(undefined),
  });

  const doUpdateMemberPermissions = useMutation(
    ({
      member,
      permission,
      choice,
    }: {
      member: TeamMember;
      permission: TeamPermission;
      choice: PermissionChoice;
    }) => {
      if (!params.id) throw new Error("Team id is missing.");

      const allow = new Set(member.teamPermissionOverrides?.allow || []);
      const deny = new Set(member.teamPermissionOverrides?.deny || []);
      allow.delete(permission);
      deny.delete(permission);

      if (choice === "allow") allow.add(permission);
      if (choice === "deny") deny.add(permission);

      return updateTeamMemberPermissions({
        teamId: params.id,
        userId: member._id,
        allow: Array.from(allow),
        deny: Array.from(deny),
      });
    },
    {
      onMutate: ({ member, permission }) => {
        setActionError("");
        setPendingPermission(`${member._id}:${permission}`);
      },
      onSuccess: saveTeam,
      onError: (error) => setActionError(
        getErrorMessage(error, "Unable to update this permission.")
      ),
      onSettled: () => setPendingPermission(""),
    }
  );

  const doUpdateTeamLimits = useMutation(updateTeamPermissionLimits, {
    onMutate: () => setActionError(""),
    onSuccess: saveTeam,
    onError: (error) => setActionError(
      getErrorMessage(error, "Unable to update the team limits.")
    ),
  });

  const doUpdateStatus = useMutation(updateTeamStatus, {
    onMutate: () => setActionError(""),
    onSuccess: (updatedTeam) => {
      saveTeam(updatedTeam);
      queryClient.invalidateQueries(["teams"]);
      queryClient.invalidateQueries(["teams", "manageable"]);
      queryClient.invalidateQueries(["teams", "incident-access"]);
    },
    onError: (error) => setActionError(
      getErrorMessage(error, "Unable to update the team status.")
    ),
  });

  const doUpdateDetails = useMutation(updateTeamDetails, {
    onMutate: () => setActionError(""),
    onSuccess: (updatedTeam) => {
      saveTeam(updatedTeam);
      setEditingDetails(false);
      queryClient.invalidateQueries(["teams"]);
      queryClient.invalidateQueries(["teams", "manageable"]);
    },
    onError: (error) => setActionError(
      getErrorMessage(error, "Unable to update the team details.")
    ),
  });

  const members = data?.members || [];
  const permissionMembers = members.filter((member) => member.accountRole !== "admin");
  const teamLeads = permissionMembers.filter((member) => getTeamRole(member) === "team_lead");
  const monitors = permissionMembers.filter((member) => getTeamRole(member) === "monitor");
  const viewers = permissionMembers.filter((member) => getTeamRole(member) === "viewer");
  const deniedTeamPermissions = data?.team.permissionLimits?.deny || [];
  const existingMemberIds = new Set(members.map((member) => member._id));
  const selectableUsers = (memberCandidates || []).filter(
    (user) => !existingMemberIds.has(user._id)
  );
  const selectedUser = selectableUsers.find((user) => user._id === selectedUserId);
  const selectedUserIsAdmin = selectedUser?.role === "admin";
  const searchIsPending =
    trimmedMemberSearch.length >= 2 && memberSearchQuery !== trimmedMemberSearch;
  const isSaving =
    doAddMember.isLoading ||
    doUpdateRole.isLoading ||
    doRemoveMember.isLoading ||
    doUpdateMemberPermissions.isLoading ||
    doUpdateTeamLimits.isLoading ||
    doUpdateDetails.isLoading ||
    doUpdateStatus.isLoading;

  const startEditingDetails = () => {
    setTeamName(data?.team.name || "");
    setTeamDescription(data?.team.description || "");
    setTeamCountryCodes(data?.team.countryCodes || []);
    setEditingDetails(true);
    setActionError("");
  };

  const getPermissionChoice = (
    member: TeamMember,
    permission: TeamPermission
  ): PermissionChoice => {
    if (member.teamPermissionOverrides?.allow.includes(permission)) return "allow";
    if (member.teamPermissionOverrides?.deny.includes(permission)) return "deny";
    return "default";
  };

  if (isError) {
    return <section className={sectionClass}>
      <Link to='/settings/teams' className={backLinkClass}><FontAwesomeIcon icon={faArrowLeft} /> Back to Teams</Link>
      <p role='alert' className={teamErrorClass}>{getErrorMessage(error, "Unable to load this team.")}</p>
    </section>;
  }

  return (
    <section className={sectionClass} aria-label='Team details'>
      <Link to='/settings/teams' className={backLinkClass}><FontAwesomeIcon icon={faArrowLeft} /> Back to Teams</Link>
      <PlaceholderDiv loading={isLoading}>
        <div className='grid grid-cols-1 gap-2.5'>
          <div className={`${teamCardClass} min-h-[130px]`}>
            {editingDetails ? (
              <form className='grid w-full gap-3' onSubmit={(event) => {
                event.preventDefault();
                if (!params.id || !teamName.trim() || doUpdateDetails.isLoading) return;
                doUpdateDetails.mutate({ teamId: params.id, name: teamName.trim(), description: teamDescription.trim(),
                  countryCodes: isAdmin ? teamCountryCodes : undefined });
              }}>
                <label className={teamFieldClass}>Team name
                  <input className={teamInputClass} value={teamName} required autoFocus
                    onChange={(event) => setTeamName(event.target.value)} disabled={doUpdateDetails.isLoading} />
                </label>
                <label className={teamFieldClass}>Description
                  <textarea className={teamInputClass} value={teamDescription} rows={3}
                    onChange={(event) => setTeamDescription(event.target.value)} disabled={doUpdateDetails.isLoading} />
                </label>
                {isAdmin && <CountryMultiSelect value={teamCountryCodes} onChange={setTeamCountryCodes} />}
                <div className='mt-0.5 flex justify-end gap-3'>
                  <AggieButton type='button' override className={`${teamButtonClass} ${teamButtonDanger}`}
                    disabled={doUpdateDetails.isLoading} onClick={() => setEditingDetails(false)}>Cancel</AggieButton>
                  <AggieButton type='submit' override className={`${teamButtonClass} ${teamButtonPrimary}`}
                    disabled={!teamName.trim() || doUpdateDetails.isLoading} loading={doUpdateDetails.isLoading}>Save</AggieButton>
                </div>
              </form>
            ) : <>
              <div className='flex flex-wrap items-center justify-between gap-4 min-[1080px]:flex-nowrap'>
                <h2 className='min-w-0 text-[26px] font-semibold leading-tight [overflow-wrap:anywhere] sm:text-3xl'>{data?.team.name || "Team"}</h2>
                <div className='flex shrink-0 items-center gap-5'>
                  <span className={statusClass}>
                    {data?.team.active === false ? "Inactive" : "Active"}
                    {isAdmin && <AggieSwitch variant='green' checked={data?.team.active !== false} disabled={!data || doUpdateStatus.isLoading}
                      label='Change team status' onChange={() => {
                        if (params.id && data) doUpdateStatus.mutate({ teamId: params.id, active: data.team.active === false });
                      }} />}
                  </span>
                  <AggieButton type='button' override className={`${teamButtonClass} ${teamButtonBlue} !min-h-[40px]`}
                    onClick={startEditingDetails}>Edit details</AggieButton>
                </div>
              </div>
              <p className='mt-0.5'>{data?.team.description || "No description"}</p>
              <div className='mt-2 flex flex-wrap items-center gap-1'>
                <span>Countries:</span>
                {data?.team.countryCodes?.length ? data.team.countryCodes.map((code) => (
                  <span key={code} className={teamChipClass}>{getCountryLabel(code)}</span>
                )) : <span className={teamMutedClass}>None assigned</span>}
              </div>
            </>}
          </div>

          {actionError && <p role='alert' className={teamErrorClass}>{actionError}</p>}
          <span className='sr-only' role='status'>{isSaving && !actionError ? "Saving changes..." : ""}</span>

          <div className='grid grid-cols-2 gap-2.5 sm:grid-cols-4' aria-label='Team statistics'>
            {[["Members", members.length], ["Team Leads", teamLeads.length], ["Monitors", monitors.length], ["Viewers", viewers.length]]
              .map(([label, count]) => <div key={label} className={`${teamCardClass} min-h-[90px] sm:min-h-[102px]`}>
                <p className={teamMutedClass}>{label}</p>
                <strong className='mt-0.5 block text-2xl leading-[1.3] text-gray-800 dark:text-gray-200'>{count}</strong>
              </div>)}
          </div>

          <section className={teamCardClass} aria-labelledby='team-members-heading'>
            <h3 id='team-members-heading' className={h3Class}>Team members</h3>
            <div className='mb-2.5 mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] md:flex-nowrap md:justify-between'>
              {(Object.keys(roleLabels) as TeamRole[]).map((role) => (
                <span key={role}><strong className={`${teamMutedClass} uppercase`}>{roleLabels[role]}:</strong> {roleAccess[role]}</span>
              ))}
            </div>
            <div className={teamTableWrapClass} role='region' aria-label='Team members' tabIndex={0}>
              <table className={`${teamTableClass} min-w-[580px]`}>
                <thead><tr>
                  <th scope='col' className={`${teamThClass} w-[25%]`}>Member</th>
                  <th scope='col' className={`${teamThClass} w-[22%]`}>Account role</th>
                  <th scope='col' className={`${teamThClass} w-[25%]`}>Role on this team</th>
                  <th scope='col' className={`${teamThClass} w-[17%]`}>Team access</th>
                  <th scope='col' className={`${teamThClass} w-[11%]`}><span className='sr-only'>Actions</span></th>
                </tr></thead>
                <tbody>{members.length ? members.map((member) => {
                  const savedRole = getTeamRole(member);
                  const displayedRole = pendingRoles[member._id] || savedRole;
                  const memberIsAdmin = member.accountRole === "admin";
                  const canEditRole = !memberIsAdmin && (isAdmin || savedRole !== "team_lead");
                  const canRemove = isAdmin || (!memberIsAdmin && savedRole !== "team_lead");
                  const memberName = member.displayName || member.username;
                  return <tr key={member._id}>
                    <td className={`${memberCellClass} pr-0`}><p className='font-semibold'>{memberName}</p><p className={teamMutedClass}>{member.email}</p></td>
                    <td className={memberCellClass}><span className={teamChipClass}>{(member.accountRole || member.role).replace(/_/g, " ")}</span></td>
                    <td className={memberCellClass}>{memberIsAdmin ? "Global Admin" : canEditRole ? (
                      <select className={`${teamInputClass} !border-[#aebed3] focus:!border-aggie-secondary-500/70`} aria-label={`Role for ${memberName}`} value={displayedRole}
                        disabled={!params.id || doUpdateRole.isLoading} onChange={(event) => {
                          if (params.id) doUpdateRole.mutate({ teamId: params.id, userId: member._id, role: event.target.value });
                        }}>
                        <option value='viewer'>Viewer</option><option value='monitor'>Monitor</option>
                        {isAdmin && <option value='team_lead'>Team Lead</option>}
                      </select>
                    ) : roleLabels[savedRole]}</td>
                    <td className={`${memberCellClass} pl-3 pr-0`}>{memberIsAdmin ? "Has access to all teams" : roleAccess[displayedRole]}</td>
                    <td className={`${memberCellClass} pl-2 pr-4 text-right`}>{canRemove && <AggieButton type='button' override className={`${teamButtonIcon} ${teamButtonDanger}`}
                      icon={faTrashCan} aria-label={`Remove ${memberName} from team`} title={`Remove ${memberName}`}
                      disabled={removingUserId === member._id} onClick={() => {
                        if (params.id) doRemoveMember.mutate({ teamId: params.id, userId: member._id });
                      }} />}</td>
                  </tr>;
                }) : <tr><td colSpan={5} className={teamEmptyClass}>No members are assigned to this team.</td></tr>}</tbody>
              </table>
            </div>
          </section>

          <section className={teamCardClass} aria-labelledby='add-member-heading'>
            <div className='mb-1 flex flex-col items-start justify-between gap-3 sm:flex-row'>
              <div><h3 id='add-member-heading' className={h3Class}>Add a team member</h3>
                <p className={`${teamMutedClass} mt-1 leading-tight`}>Add an existing account or create a new one. Permission exceptions are available under Member permission exceptions.</p>
              </div>
              <AggieButton type='button' override className={`${teamButtonClass} ${teamButtonPrimary} !min-h-[40px]`}
                disabled={data?.team.active === false} onClick={() => setCreateUserOpen(true)}>Create new Aggie member</AggieButton>
            </div>
            <form className='grid grid-cols-1 items-end gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]' onSubmit={(event) => {
              event.preventDefault();
              if (!params.id || !selectedUserId || doAddMember.isLoading || data?.team.active === false) return;
              doAddMember.mutate({ teamId: params.id, userId: selectedUserId, role: selectedUserIsAdmin ? "viewer" : selectedRole });
            }}>
              <div className={teamFieldClass}>
                <label htmlFor='team-member-search'>User</label>
                <div className='relative'>
                  <input id='team-member-search' type='search' className={teamInputClass} value={memberSearch}
                    placeholder='Search by name or username' disabled={data?.team.active === false || doAddMember.isLoading}
                    onChange={(event) => { setMemberSearch(event.target.value); setSelectedUserId(""); }} />
                  {!selectedUserId && trimmedMemberSearch.length >= 2 && <div className='absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-slate-200 bg-white shadow-[0_4px_12px_#0002] dark:border-slate-600 dark:bg-gray-800'>
                    {searchIsPending || isSearchingMembers ? <p className='p-2.5'>Searching...</p> : memberSearchFailed ? <p className='p-2.5'>Search failed. Try again.</p>
                      : selectableUsers.length ? selectableUsers.map((user) => (
                        <button key={user._id} type='button' className='block w-full p-2.5 text-left hover:bg-slate-100 dark:hover:bg-[#263244]' onClick={() => {
                          setSelectedUserId(user._id); setMemberSearch(user.displayName || user.username);
                        }}>
                          <strong>{user.displayName || user.username}</strong>
                          {user.displayName && <span className={teamMutedClass}> {user.username}</span>}
                          {user.role === "admin" && <span className={teamMutedClass}> (Global admin)</span>}
                        </button>
                      )) : <p className='p-2.5'>No available users found</p>}
                  </div>}
                </div>
              </div>
              <label className={teamFieldClass}>Role on this team
                {selectedUserIsAdmin ? <span className={teamInputClass}>Global Admin</span> : (
                  <select className={teamInputClass} aria-label='Role on this team' value={selectedRole} disabled={data?.team.active === false || doAddMember.isLoading}
                    onChange={(event) => setSelectedRole(event.target.value as TeamRole)}>
                    <option value='viewer'>Viewer</option><option value='monitor'>Monitor</option>
                    {isAdmin && <option value='team_lead'>Team Lead</option>}
                  </select>
                )}
              </label>
              <AggieButton type='submit' override className={`${teamButtonClass} ${teamButtonBlue} justify-self-end sm:justify-self-auto`} icon={faPlus}
                disabled={!params.id || !selectedUserId || doAddMember.isLoading || data?.team.active === false}
                loading={doAddMember.isLoading}>Add</AggieButton>
            </form>
            {data?.team.active === false && <p className={`${teamMutedClass} my-2.5 rounded-md border border-slate-200 px-3 py-2.5 dark:border-slate-600`}>Reactivate this team before adding new members.</p>}
          </section>

          <section className={teamCardClass} aria-labelledby='team-limits-heading'>
            <h3 id='team-limits-heading' className={h3Class}>Team-wide limits</h3>
            <p className={`${teamMutedClass} mt-[5px]`}>These limits apply to everyone on the team, even when a member has a broader role.</p>
            {teamPermissionGroups.map((group) => <fieldset key={group.id} className='mt-3.5 min-w-0'>
              <legend className={legendClass}>{group.label}</legend>
              <div className='grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-5'>
              {group.permissions.filter((permission) => permission.key !== "view data").map((permission) => {
                const blocked = deniedTeamPermissions.includes(permission.key);
                return <div key={permission.key} className={`rounded border px-5 py-[18px] ${blocked
                  ? "border-slate-200 bg-slate-100 dark:border-slate-600 dark:bg-[#263244]"
                  : "border-emerald-200 bg-green-50 dark:border-[#31724f] dark:bg-[#17382a]"}`}>
                  <div className='flex min-h-6 items-center justify-between gap-2.5'><strong className='font-semibold leading-[1.1]'>{permission.label}</strong>
                    <span className={statusClass}>{blocked ? "Blocked" : "Allowed"}
                      <AggieSwitch variant='green' checked={!blocked} disabled={!isAdmin || !params.id || doUpdateTeamLimits.isLoading}
                        label={`Allow ${permission.label.toLowerCase()}`} onChange={() => {
                          if (!params.id) return;
                          const deny = blocked ? deniedTeamPermissions.filter((item) => item !== permission.key) : [...deniedTeamPermissions, permission.key];
                          doUpdateTeamLimits.mutate({ teamId: params.id, deny });
                        }} />
                    </span>
                  </div><p className={`${teamMutedClass} mt-2 line-clamp-2 leading-tight`}>{permission.description}</p>
                </div>;
              })}
              </div>
            </fieldset>)}
            {!isAdmin && <p className={`${teamMutedClass} mt-[5px]`}>Only an administrator can change limits for the whole team.</p>}
          </section>

          <section className={teamCardClass} aria-labelledby='permission-exceptions-heading'>
            <h3 id='permission-exceptions-heading' className={h3Class}>Member permission exceptions</h3>
            <p className={`${teamMutedClass} mt-[5px]`}>Global administrators have access to all teams. Team permission exceptions do not apply to these accounts.</p>
            <p className={`${teamMutedClass} mt-[5px]`}>Account-level KPI denies still apply. Platform-wide KPI access is managed on the user's profile.</p>
            <p className='mb-1 mt-2.5'>*Custom override</p>
            {teamPermissionGroups.map((group) => {
              const columnWidths = group.id === "kpi" ? ["w-[40%]", "w-[40%]"] : ["w-[23%]", "w-[23%]", "w-[34%]"];
              return <fieldset key={group.id} className='mt-3.5 min-w-0'>
              <legend className={legendClass}>{group.label}</legend>
              <div className={teamTableWrapClass} role='region' aria-label={`Member permission exceptions: ${group.label}`} tabIndex={0}>
              <table className={`${teamTableClass} min-w-[560px]`}>
                <thead><tr>
                  <th scope='col' className={`${teamThClass} ${permissionCellX} w-[20%]`}>Member</th>
                  {group.permissions.map((permission, index) => <th key={permission.key} scope='col'
                    className={`${teamThClass} ${permissionCellX} ${columnWidths[index]}`}>{permission.label}</th>)}
                </tr></thead>
                <tbody>{permissionMembers.length ? permissionMembers.map((member) => {
                  const savedRole = getTeamRole(member);
                  const canEditPermissions = isAdmin || savedRole !== "team_lead";
                  const memberName = member.displayName || member.username;
                  return <tr key={member._id}>
                    <td className={permissionCellClass}><p className='font-semibold'>{memberName}</p><p>{roleLabels[savedRole]}</p></td>
                    {group.permissions.map((permission) => {
                      const choice = getPermissionChoice(member, permission.key);
                      const blockedByTeam = deniedTeamPermissions.includes(permission.key);
                      const allowed = !blockedByTeam && member.teamPermissions?.includes(permission.key) === true;
                      const pendingKey = `${member._id}:${permission.key}`;
                      return <td key={permission.key} className={permissionCellClass}><label className='flex flex-col items-start gap-1'>
                        <span className='sr-only'>{permission.label} for {memberName}</span>
                        <select className={teamInputClass} aria-label={`${permission.label} for ${memberName}`} value={choice}
                          disabled={!canEditPermissions || doUpdateMemberPermissions.isLoading || blockedByTeam}
                          onChange={(event) => doUpdateMemberPermissions.mutate({ member, permission: permission.key, choice: event.target.value as PermissionChoice })}>
                          <option value='default'>Use team role</option><option value='allow'>Always allow</option><option value='deny'>Never allow</option>
                        </select>
                        <span className={`inline-block rounded-[20px] px-1.5 py-[3px] ${allowed
                          ? "bg-[#b8f1d2] text-[#226d47] dark:bg-[#226044] dark:text-[#c0f5d8]"
                          : `bg-slate-100 dark:bg-gray-700 ${teamMutedClass}`}`}>
                          {choice !== "default" && "*"}{pendingPermission === pendingKey ? "Saving..." : blockedByTeam ? "Blocked for team" : allowed ? "Allowed" : "Not allowed"}
                        </span>
                      </label></td>;
                    })}
                  </tr>;
                }) : <tr><td colSpan={group.permissions.length + 1} className={teamEmptyClass}>No members use team permission exceptions.</td></tr>}</tbody>
              </table>
              </div>
            </fieldset>;
            })}
          </section>
        </div>
      </PlaceholderDiv>
      <AggieDialog isOpen={createUserOpen} onClose={() => setCreateUserOpen(false)} className='px-3 py-4 w-full max-w-lg'
        data={{ title: `Create member for ${data?.team.name || "team"}` }}>
        <CreateEditUserForm onClose={() => {
          setCreateUserOpen(false);
          queryClient.invalidateQueries(["teams", params.id]);
          queryClient.invalidateQueries(["users", "member-candidates"]);
        }} currentUserRole={session?.role} scopedTeamLead={isScopedTeamLead} creationTeamIds={params.id ? [params.id] : []} />
      </AggieDialog>
    </section>
  );
};

export default TeamDetails;
