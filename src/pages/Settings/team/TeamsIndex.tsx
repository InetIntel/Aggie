import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass, faPlus, faTrashCan, faXmark } from "@fortawesome/free-solid-svg-icons";
import { createTeam, deleteTeam, getTeams } from "../../../api/teams";
import AggieButton from "../../../components/AggieButton";
import { getCountryLabel } from "../../../components/CountryMultiSelect";
import {
  teamButtonClass, teamButtonDanger, teamButtonPrimary, teamCardClass, teamEmptyClass, teamErrorClass, teamFieldClass,
  teamInputClass, teamLinkClass, teamTableClass, teamTableWrapClass, teamTdClass, teamThClass,
} from "./teamStyles";

interface IProps { session?: { role?: string }; }

const getErrorMessage = (error: unknown, fallback: string) => {
  const response = (error as { response?: { data?: unknown } })?.response;
  return typeof response?.data === "string" ? response.data : fallback;
};

const TeamsIndex = ({ session }: IProps) => {
  const canCreateTeams = session?.role === "admin" || session?.role === "team_lead";
  const queryClient = useQueryClient();
  const { data: teams, isLoading, isError } = useQuery(["teams", "all"], getTeams);
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [teamSearch, setTeamSearch] = useState("");
  const [actionError, setActionError] = useState("");
  const createButton = useRef<HTMLButtonElement>(null);
  const closeCreateForm = () => {
    setCreatingTeam(false);
    setName("");
    setDescription("");
    setActionError("");
    window.requestAnimationFrame(() => createButton.current?.focus());
  };
  const normalizedSearch = teamSearch.trim().toLowerCase();
  const filteredTeams = (teams || []).filter((team) => {
    const countryText = (team.countryCodes || []).map(getCountryLabel).join(" ");
    return [team.name, team.description || "", countryText]
      .some((value) => value.toLowerCase().includes(normalizedSearch));
  });
  const doCreateTeam = useMutation(createTeam, {
    onMutate: () => setActionError(""),
    onSuccess: () => { closeCreateForm(); queryClient.invalidateQueries(["teams"]); },
    onError: (error) => setActionError(getErrorMessage(error, "Unable to create this team. Please try again.")),
  });
  const doDeleteTeam = useMutation(deleteTeam, {
    onMutate: () => setActionError(""),
    onSuccess: () => { queryClient.invalidateQueries(["teams"]); queryClient.invalidateQueries(["users"]); },
    onError: (error) => setActionError(getErrorMessage(error, "Unable to delete this team. Please try again.")),
  });
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || doCreateTeam.isLoading) return;
    doCreateTeam.mutate({ name: name.trim(), description: description.trim(), active: true });
  }
  return (
    <section className='mt-3 max-w-3xl pb-8 text-xs leading-snug' aria-labelledby='teams-heading'>
      <div className='mb-2 flex items-start justify-between gap-4 sm:items-center'>
        <h2 id='teams-heading' className='text-[26px] font-semibold leading-tight sm:text-3xl'>Teams</h2>
        {canCreateTeams && <AggieButton ref={createButton} override className={`${teamButtonClass} ${teamButtonPrimary}`}
          icon={faPlus} disabled={creatingTeam} aria-expanded={creatingTeam} aria-controls='create-team-form'
          onClick={() => setCreatingTeam(true)}>Create new team</AggieButton>}
      </div>
      <div className='mb-2 flex w-[348px] max-w-full overflow-hidden rounded-xl border border-slate-300 focus-within:border-aggie-secondary-500/70 focus-within:shadow-[0_0_6px_rgb(35_127_158/0.35)]'>
        <input type='search' value={teamSearch} onChange={(event) => setTeamSearch(event.target.value)}
          placeholder='Search teams or countries' aria-label='Search teams or countries'
          className={`${teamInputClass} !rounded-none !border-0 !px-5 !py-2.5 focus:!shadow-none`} />
        <span className='grid w-10 shrink-0 place-items-center border-l border-slate-300 bg-slate-50 text-base dark:bg-[#263244]' aria-hidden='true'>
          <FontAwesomeIcon icon={faMagnifyingGlass} />
        </span>
      </div>
      {actionError && <p role='alert' className={teamErrorClass}>{actionError}</p>}
      {isError ? <p role='alert' className={teamErrorClass}>Unable to load teams. Please try again.</p> : (
        <div className={teamTableWrapClass} role='region' aria-label='Teams' tabIndex={0}>
          <table className={`${teamTableClass} min-w-[560px]`} aria-busy={isLoading}>
            <thead><tr>
              <th scope='col' className={`${teamThClass} w-[36.3%]`}>Name</th>
              <th scope='col' className={`${teamThClass} w-[36.3%]`}>Description</th>
              <th scope='col' className={`${teamThClass} w-[10.6%]`}>Status</th>
              <th scope='col' className={`${teamThClass} w-[16.8%]`}><span className='sr-only'>Actions</span></th>
            </tr></thead>
            <tbody>
              {isLoading ? <tr><td colSpan={4} className={teamEmptyClass}>Loading teams...</td></tr> : filteredTeams.length ? (
                filteredTeams.map((team) => <tr key={team._id}>
                  <td className={`${teamTdClass} h-[66px]`}>
                    <Link to={`/settings/team/${team._id}`} className={`${teamLinkClass} font-semibold`}>{team.name}</Link>
                  </td>
                  <td className={`${teamTdClass} h-[66px]`}>{team.description || "No description"}</td>
                  <td className={`${teamTdClass} h-[66px]`}>{team.active === false ? "Inactive" : "Active"}</td>
                  <td className={`${teamTdClass} h-[66px] pl-0 pr-[25px] text-right`}>
                    {canCreateTeams && <AggieButton override className={`${teamButtonClass} ${teamButtonDanger}`} icon={faTrashCan}
                    aria-label={`Delete team ${team.name}`} disabled={doDeleteTeam.isLoading}
                    onClick={() => {
                      if (window.confirm(`Delete team "${team.name}"? This will remove it from assigned users.`)) doDeleteTeam.mutate(team._id);
                    }}>Delete</AggieButton>}</td>
                </tr>)
              ) : <tr><td colSpan={4} className={teamEmptyClass}>
                {teams?.length ? "No teams match your search." : "No teams have been created yet."}
              </td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {canCreateTeams && creatingTeam && (
        <form id='create-team-form' onSubmit={onSubmit} className={`${teamCardClass} mt-2.5 grid gap-3`} aria-labelledby='create-team-heading'>
          <h3 id='create-team-heading' className='text-base font-semibold leading-tight'>Create new team</h3>
          <label className={teamFieldClass}>Name
            <input className={`${teamInputClass} min-h-[34px] !px-1.5 !py-[3px] sm:min-h-0`} value={name} onChange={(event) => setName(event.target.value)}
              placeholder='Team name' required autoFocus disabled={doCreateTeam.isLoading} />
          </label>
          <label className={teamFieldClass}>Description
            <textarea className={`${teamInputClass} min-h-[90px] resize-y !px-1.5 !py-[5px]`} value={description} onChange={(event) => setDescription(event.target.value)}
              placeholder='Optional description' rows={4} disabled={doCreateTeam.isLoading} />
          </label>
          <div className='mt-0.5 flex justify-between gap-3'>
            <AggieButton type='button' override className={`${teamButtonClass} ${teamButtonDanger}`} icon={faXmark}
              disabled={doCreateTeam.isLoading} onClick={closeCreateForm}>Cancel</AggieButton>
            <AggieButton type='submit' override className={`${teamButtonClass} ${teamButtonPrimary}`} icon={faPlus}
              disabled={doCreateTeam.isLoading || !name.trim()} loading={doCreateTeam.isLoading}>Create new team</AggieButton>
          </div>
        </form>
      )}
    </section>
  );
};
export default TeamsIndex;
