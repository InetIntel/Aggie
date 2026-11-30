import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faMagnifyingGlass, faPlus, faTrashCan, faXmark } from "@fortawesome/free-solid-svg-icons";
import { createTeam, deleteTeam, getTeams } from "../../../api/teams";
import AggieButton from "../../../components/AggieButton";
import { getCountryLabel } from "../../../components/CountryMultiSelect";
import "./teams.css";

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
    <section className='teams-ui' aria-labelledby='teams-heading'>
      <div className='team-page-header'>
        <h2 id='teams-heading'>Teams</h2>
        {canCreateTeams && <AggieButton ref={createButton} override className='team-button team-button-primary'
          icon={faPlus} disabled={creatingTeam} aria-expanded={creatingTeam} aria-controls='create-team-form'
          onClick={() => setCreatingTeam(true)}>Create new team</AggieButton>}
      </div>
      <div className='team-search'>
        <input type='search' value={teamSearch} onChange={(event) => setTeamSearch(event.target.value)}
          placeholder='Search teams or countries' aria-label='Search teams or countries' className='team-input' />
        <span className='team-search-icon' aria-hidden='true'><FontAwesomeIcon icon={faMagnifyingGlass} /></span>
      </div>
      {actionError && <p role='alert' className='team-feedback team-feedback-error'>{actionError}</p>}
      {isError ? <p role='alert' className='team-feedback team-feedback-error'>Unable to load teams. Please try again.</p> : (
        <div className='team-table-scroll' role='region' aria-label='Teams' tabIndex={0}>
          <table className='team-table team-list-table' aria-busy={isLoading}>
            <thead><tr>
              <th scope='col'>Name</th><th scope='col'>Description</th><th scope='col'>Status</th>
              <th scope='col'><span className='sr-only'>Actions</span></th>
            </tr></thead>
            <tbody>
              {isLoading ? <tr><td colSpan={4} className='team-empty'>Loading teams...</td></tr> : filteredTeams.length ? (
                filteredTeams.map((team) => <tr key={team._id}>
                  <td><Link to={`/settings/team/${team._id}`}>{team.name}</Link></td>
                  <td>{team.description || "No description"}</td>
                  <td>{team.active === false ? "Inactive" : "Active"}</td>
                  <td>{canCreateTeams && <AggieButton override className='team-button team-button-danger' icon={faTrashCan}
                    aria-label={`Delete team ${team.name}`} disabled={doDeleteTeam.isLoading}
                    onClick={() => {
                      if (window.confirm(`Delete team "${team.name}"? This will remove it from assigned users.`)) doDeleteTeam.mutate(team._id);
                    }}>Delete</AggieButton>}</td>
                </tr>)
              ) : <tr><td colSpan={4} className='team-empty'>
                {teams?.length ? "No teams match your search." : "No teams have been created yet."}
              </td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {canCreateTeams && creatingTeam && (
        <form id='create-team-form' onSubmit={onSubmit} className='team-card team-create-form' aria-labelledby='create-team-heading'>
          <h3 id='create-team-heading'>Create new team</h3>
          <label className='team-field'>Name
            <input className='team-input' value={name} onChange={(event) => setName(event.target.value)}
              placeholder='Team name' required autoFocus disabled={doCreateTeam.isLoading} />
          </label>
          <label className='team-field'>Description
            <textarea className='team-input' value={description} onChange={(event) => setDescription(event.target.value)}
              placeholder='Optional description' rows={4} disabled={doCreateTeam.isLoading} />
          </label>
          <div className='team-form-actions'>
            <AggieButton type='button' override className='team-button team-button-danger' icon={faXmark}
              disabled={doCreateTeam.isLoading} onClick={closeCreateForm}>Cancel</AggieButton>
            <AggieButton type='submit' override className='team-button team-button-primary' icon={faPlus}
              disabled={doCreateTeam.isLoading || !name.trim()} loading={doCreateTeam.isLoading}>Create new team</AggieButton>
          </div>
        </form>
      )}
    </section>
  );
};
export default TeamsIndex;
