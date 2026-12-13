import { getIncidentCreationTeamIds } from "../../utils/permissions";
import { usePermission } from "../../hooks/usePermission";
import { useQuery } from "@tanstack/react-query";
import React, { useState } from "react";
import {
  faCircleMinus,
  faUsers,
  faMagnifyingGlassChart,
  faComments,
  faBullhorn,
  faBackwardStep,
  faForwardStep,
  faLock,
} from "@fortawesome/free-solid-svg-icons";
import { faCompass } from "@fortawesome/free-regular-svg-icons";

import { Field, useField } from "formik";
import * as Yup from "yup";
import {
  PUBLISHED_OPTIONS,
  Group,
  GroupEditableData,
  IncidentAccessMode,
} from "../../api/groups/types";
import { getUserDirectory } from "../../api/users";
import { getAllAsns } from "../../api/asn";
import type { AsnInfo } from "../../api/asn/types";
import { getSession } from "../../api/session";
import { getIncidentAccessTeams } from "../../api/teams";
import type { Team } from "../../api/teams/types";

import FormikDateTime from "../../components/FormikDateTime";
import FormikDropdown from "../../components/FormikDropdown";
import FormikInput from "../../components/FormikInput";
import FormikMultiCombobox from "../../components/FormikMultiCombobox";
import FormikSwitch from "../../components/FormikSwitch";
import FormikWithSchema from "../../components/FormikWithSchema";
import { getGeoScopes } from "../../api/geoscope";
import CountryMultiSelect, { getCountryLabel } from "../../components/CountryMultiSelect";
import AggieDialog from "../../components/AggieDialog";
import AggieButton from "../../components/AggieButton";

const IncidentCountryFields = ({ editable }: { editable: boolean }) => {
  const [field, , helpers] = useField<string[]>("countryCodes");
  return <div className='rounded border border-slate-300 p-3'>
    {editable ? <CountryMultiSelect label='Incident countries' value={field.value || []} onChange={(codes) => helpers.setValue(codes)} />
      : <p>Incident countries: {(field.value || []).join(", ") || "None assigned"}</p>}
  </div>;
};

export type IncidentFormValues = Partial<
  Omit<GroupEditableData, "verification_status" | "confirmation_status">
> & {
  verification_status?: string | boolean | null;
  confirmation_status?: string | boolean | null;
};

const incidentSchema = Yup.object().shape({
  title: Yup.string().required("Group name required"),
  locationName: Yup.string(), //keep in schema for backward compatibility
  closed: Yup.boolean(),
  verification_status: Yup.string(),
  confirmation_status: Yup.string(),
  publication_status: Yup.array(Yup.string())
    .required("publication status required")
    .min(1)
    .max(2)
    .test(
      "is-published",
      "Incident cannot be both Not Published and Published",
      (value) => {
        if (!value) return true;
        return !(
          value.includes("Not Published") && value.includes("Published")
        );
      },
    ),
  assignedTo: Yup.array().of(Yup.string()).optional().default([]),
  notes: Yup.string(),
  // "" means "no date". Cast it to null so Yup does not reject it.
  incidentStartedAt: Yup.date()
    .nullable()
    .transform((value, original) => (original === "" ? null : value)),
  incidentEndedAt: Yup.date()
    .nullable()
    .transform((value, original) => (original === "" ? null : value)),
  impactedAsns: Yup.array().of(Yup.string()).optional().default([]),
  impactedGeoScopes: Yup.array().of(Yup.string()).optional().default([]),
  countryCodes: Yup.array().of(Yup.string()).default([]),
  accessPolicyMode: Yup.string().oneOf(["public", "restricted"]),
  accessPolicyTeams: Yup.array()
    .of(Yup.string())
    .when("accessPolicyMode", {
      is: "restricted",
      then: Yup.array()
        .of(Yup.string())
        .min(1, "Select at least one team for a restricted incident"),
    }),
});

interface IncidentFormSubmitValues extends GroupEditableData {
  accessPolicyMode: IncidentAccessMode;
  accessPolicyTeams: string[];
}

const getIncidentAccessTeamIds = (group?: Group) => {
  return (group?.accessPolicy?.teams || []).map((team) =>
    typeof team === "string" ? team : team._id,
  );
};

const IncidentAccessPolicyFields = ({ teams, allowPublic }: { teams?: Team[]; allowPublic: boolean }) => {
  const [modeField] = useField<IncidentAccessMode>("accessPolicyMode");
  const [teamsField, teamsMeta, teamsHelpers] =
    useField<string[]>("accessPolicyTeams");
  const selectedTeamIds = teamsField.value || [];

  const toggleTeam = (teamId: string) => {
    if (selectedTeamIds.includes(teamId)) {
      teamsHelpers.setValue(selectedTeamIds.filter((id) => id !== teamId));
      return;
    }
    teamsHelpers.setValue([...selectedTeamIds, teamId]);
  };

  return (
    <div className="rounded border border-slate-300 bg-slate-50 dark:bg-gray-900 p-3">
      <h3 className="font-medium mb-1">Team restriction</h3>

      <FormikDropdown
        name="accessPolicyMode"
        label="Allowed teams"
        icon={faLock}
        list={[
          ...(allowPublic ? [{ _id: "public", label: "No additional team restriction" }] : []),
          { _id: "restricted", label: "Restricted to teams" },
        ]}
      />

      {modeField.value === "restricted" && (
        <div className="flex flex-col gap-2 mt-3">
          <span className="text-slate-600 dark:text-gray-400">
            Allowed Teams
          </span>
          {teams && teams.length > 0 ? (
            teams.map((team) => (
              <label key={team._id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selectedTeamIds.includes(team._id)}
                  onChange={() => toggleTeam(team._id)}
                />
                <span>{team.name}</span>
              </label>
            ))
          ) : (
            <p className="text-sm text-slate-500">No teams are available.</p>
          )}
          {teamsMeta.touched && teamsMeta.error && (
            <p className="text-sm text-orange-600">{teamsMeta.error}</p>
          )}
        </div>
      )}
    </div>
  );
};

const IncidentAccessSummary = ({ editable, allowPublic, teams }: { editable: boolean; allowPublic: boolean; teams?: Team[] }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [countries] = useField<string[]>("countryCodes");
  const [mode] = useField<IncidentAccessMode>("accessPolicyMode");
  const [selectedTeams] = useField<string[]>("accessPolicyTeams");
  const countryNames = (countries.value || []).map(getCountryLabel);
  const restrictedToTeams = mode.value === "restricted";
  const teamNames = (selectedTeams.value || []).map((id) => teams?.find((team) => team._id === id)?.name || id);
  const missingTeams = restrictedToTeams && !teamNames.length;
  const summary = [
    countryNames.length ? countryNames.join(", ") : "No country assigned",
    restrictedToTeams ? (teamNames.length ? `Teams: ${teamNames.join(", ")}` : "Select allowed teams") : "No additional team restriction",
  ].join(" · ");

  return <>
    <div className='rounded border border-slate-300 p-3 flex flex-wrap items-center justify-between gap-3'>
      <div className='min-w-0 flex-1'>
        <h3 className='font-medium'>Access</h3>
        <p className='text-sm text-slate-600 dark:text-gray-300 break-words'>
          {!countryNames.length && !restrictedToTeams ? "Everyone in Aggie" : summary}
        </p>
        {missingTeams && <p className='text-sm text-orange-600'>Select at least one allowed team in Manage access.</p>}
      </div>
      {editable && <AggieButton type='button' variant='secondary' icon={faLock} onClick={() => setIsOpen(true)}>
        Manage access
      </AggieButton>}
    </div>
    <AggieDialog isOpen={isOpen} onClose={() => setIsOpen(false)} data={{ title: "Manage incident access" }} className='p-4 w-full max-w-lg'>
      <div className='flex flex-col gap-3'>
        <IncidentCountryFields editable={editable} />
        <IncidentAccessPolicyFields teams={teams} allowPublic={allowPublic} />
        {missingTeams && <p className='text-sm text-orange-600'>Select at least one allowed team.</p>}
        <div className='border-t border-slate-300 pt-3 flex justify-end'>
          <AggieButton type='button' variant='primary' disabled={missingTeams} onClick={() => setIsOpen(false)}>Done</AggieButton>
        </div>
      </div>
    </AggieDialog>
  </>;
};

type ManualFlagName = "incidentStartedAtManual" | "incidentEndedAtManual";

// An incident time field. When the time was set manually, it shows a
// "Use alert time" button that sets the manual flag to false. The backend
// then calculates the time from the member alerts again on save.
const IncidentTimeField = ({
  name,
  flagName,
  wasManual,
  label,
  icon,
  clearable,
  emptyText,
}: {
  name: "incidentStartedAt" | "incidentEndedAt";
  flagName: ManualFlagName;
  wasManual: boolean;
  label: string;
  icon: React.ComponentProps<typeof FormikDateTime>["icon"];
  clearable?: boolean;
  emptyText?: string;
}) => {
  const [flag, , flagHelpers] = useField<boolean>(flagName);
  const resetPending = wasManual && flag.value === false;

  let hint: React.ReactNode = null;
  if (wasManual && !resetPending) {
    hint = (
      <p className="text-sm text-slate-500 dark:text-gray-500 ml-1">
        {/* Set manually. Alert updates do not change it.{" "} */}
        <button
          type="button"
          className="underline hover:text-slate-800 dark:hover:text-gray-200"
          onClick={() => flagHelpers.setValue(false)}
        >
          Revert to default
        </button>
      </p>
    );
  } else if (resetPending) {
    hint = (
      <p className="text-sm text-slate-500 dark:text-gray-500 ml-1">
        This time is calculated from the alerts when you save.{" "}
        <button
          type="button"
          className="underline hover:text-slate-800 dark:hover:text-gray-200"
          onClick={() => flagHelpers.setValue(true)}
        >
          Undo
        </button>
      </p>
    );
  }

  return (
    <FormikDateTime
      name={name}
      label={label}
      icon={icon}
      clearable={clearable}
      emptyText={resetPending ? undefined : emptyText}
      hint={hint}
      // A manual change makes the time manual again.
      onUserChange={() => flagHelpers.setValue(true)}
    />
  );
};

interface IProps {
  group?: Group;
  initialValues?: IncidentFormValues;
  onSubmit: (values: Partial<GroupEditableData>) => void;
  onCancel: () => void;
  isLoading: boolean;
}

const CreateEditIncidentForm = ({
  group,
  initialValues,
  onSubmit,
  onCancel,
  isLoading,
}: IProps) => {
  const canEdit = usePermission(group ? "edit data" : "create incident", group);
  const { data: users } = useQuery(["users", "directory"], getUserDirectory);
  const { data: asns } = useQuery<AsnInfo[]>(["asns"], getAllAsns);
  const { data: geoOptions } = useQuery(["geoScopes"], getGeoScopes);
  const { data: session } = useQuery(["session"], getSession, {
    staleTime: 50000,
  });
  const canManageIncidentAccess = usePermission("manage incident access", group);
  const { data: incidentAccessTeams } = useQuery(
    ["teams", "incident-access"],
    getIncidentAccessTeams,
    {
      enabled: canManageIncidentAccess,
      staleTime: 50000,
    },
  );

  const creationTeamIds = getIncidentCreationTeamIds(session);
  const requiresTeamPolicy = !group && session?.accountPermissions?.includes("edit data") === false;

  return (
    <>
      <FormikWithSchema
        permission={group ? "edit data" : "create incident"}
        initialValues={{
          title: initialValues?.title || group?.title || "",
          countryCodes: initialValues?.countryCodes || group?.countryCodes || [],
          locationName:
            initialValues?.locationName || group?.locationName || "",
          closed: initialValues?.closed ?? group?.closed ?? false,
          verification_status:
            initialValues?.verification_status ??
            group?.verification_status ??
            "maybe",
          confirmation_status:
            initialValues?.confirmation_status ??
            group?.confirmation_status ??
            "maybe",
          // An empty array (e.g. seeded/legacy incidents) would fail the
          // `min(1)` rule and silently disable Save, so fall back to the default.
          publication_status: initialValues?.publication_status?.length
            ? initialValues.publication_status
            : group?.publication_status?.length
              ? group.publication_status
              : ["Not Published"],
          assignedTo:
            initialValues?.assignedTo ||
            group?.assignedTo?.map((i) => i._id) ||
            [],
          notes: initialValues?.notes || group?.notes || "",
          incidentStartedAt:
            initialValues?.incidentStartedAt || group?.incidentStartedAt || "",
          incidentEndedAt:
            initialValues?.incidentEndedAt || group?.incidentEndedAt || "",
          incidentStartedAtManual: !!group?.incidentStartedAtManual,
          incidentEndedAtManual: !!group?.incidentEndedAtManual,
          impactedAsns:
            initialValues?.impactedAsns || group?.impactedAsns || [],
          impactedGeoScopes:
            initialValues?.impactedGeoScopes || group?.impactedGeoScopes || [],
          accessPolicyMode: group?.accessPolicy?.mode || (requiresTeamPolicy ? "restricted" : "public"),
          accessPolicyTeams: group ? getIncidentAccessTeamIds(group) : requiresTeamPolicy ? creationTeamIds.slice(0, 1) : [],
        }}
        schema={incidentSchema}
        onSubmit={(values: IncidentFormSubmitValues) => {
          if (!canEdit) return;
          const {
            accessPolicyMode,
            accessPolicyTeams,
            ...incidentValues
          } = values;
          const {
            incidentStartedAtManual,
            incidentEndedAtManual,
            ...timeValues
          } = incidentValues;
          const payload: Partial<GroupEditableData> = {
            ...timeValues,
            // Send null (not "") so the backend clears the date.
            incidentStartedAt: incidentValues.incidentStartedAt || null,
            incidentEndedAt: incidentValues.incidentEndedAt || null,
            _id: group?._id,
          };
          // The backend sets a changed time as manual. Send false only to go
          // back to the time calculated from the alerts.
          if (group?.incidentStartedAtManual && incidentStartedAtManual === false) {
            payload.incidentStartedAtManual = false;
          }
          if (group?.incidentEndedAtManual && incidentEndedAtManual === false) {
            payload.incidentEndedAtManual = false;
          }

          if (canManageIncidentAccess) {
            payload.accessPolicy = {
              mode: accessPolicyMode,
              teams: accessPolicyMode === "restricted" ? accessPolicyTeams : [],
            };
          }
          if (!canManageIncidentAccess) delete payload.countryCodes;

          onSubmit(payload);
        }}
        disabled={!canEdit}
        loading={isLoading}
        onSubmitText={!!group ? "Update Incident" : "Create Incident"}
        onClose={onCancel}
      >
        <div className="flex gap-6 text-slate-200 dark:text-gray-300 pb-1">
          <FormikSwitch name="closed" label="Closed" icon={faCircleMinus} />
        </div>
        <FormikInput name="title" label="Title" />
        <IncidentAccessSummary
          editable={canManageIncidentAccess}
          allowPublic={session?.accountPermissions?.includes("edit data") === true}
          teams={incidentAccessTeams?.filter((team) =>
            session?.role === "admin" || session?.role === "team_lead" ||
            session?.teamPermissions?.[team._id]?.includes("edit data")
          )}
        />
        <FormikMultiCombobox
          name="assignedTo"
          unitLabel="User"
          label="Assign User to Incident"
          icon={faUsers}
          list={
            users?.map((i) => {
              return { key: i._id, value: i.username };
            }) || [{ key: "", value: "loading" }]
          }
        />

        <div className=" border-b"></div>

        <FormikDropdown
          name="verification_status"
          label="Outage verified?"
          list={[
            // https://formik.org/docs/guides/validation#frequently-asked-questions
            // Formik uses undefined to represent empty states.
            { _id: "maybe", label: "Verifying" },
            { _id: "true", label: "Verified" },
            { _id: "false", label: "Unable to Verify" },
          ]}
          placeholder="Verifying"
          icon={faMagnifyingGlassChart}
        />
        <FormikDropdown
          name="confirmation_status"
          label="Reason confirmed?"
          list={[
            { _id: "maybe", label: "Confirming" },
            { _id: "true", label: "Confirmed" },
            { _id: "false", label: "Unable to Confirm" },
          ]}
          placeholder="Confirming"
          icon={faComments}
        />
        <FormikMultiCombobox
          name="publication_status"
          unitLabel="status"
          label="Published?"
          icon={faBullhorn}
          list={PUBLISHED_OPTIONS.map((i) => {
            return { key: i, value: i };
          })}
        />
        {/* show only in edit mode */}
        {group && (
          <>
            <FormikMultiCombobox
              name="impactedAsns"
              unitLabel="ASN"
              label="Impacted ASNs"
              icon={faMagnifyingGlassChart}
              list={
                asns?.map((a) => {
                  const num = a.number ?? Number(a.asn.replace(/^as/i, ""));
                  const parts = [`AS${num}`, a.name || undefined].filter(
                    Boolean,
                  );
                  return {
                    key: a.asn, // form: "as58303"
                    value: parts.join(" — "), // label shown in UI
                  };
                }) || [{ key: "", value: "Loading ASNs…" }]
              }
            />
            <FormikMultiCombobox
              name="impactedGeoScopes"
              unitLabel="area"
              label="Impacted Geographic Areas"
              icon={faCompass}
              list={
                geoOptions?.map((g) => ({ key: g.key, value: g.value })) || []
              }
            />
            <IncidentTimeField
              name="incidentStartedAt"
              flagName="incidentStartedAtManual"
              wasManual={!!group?.incidentStartedAtManual}
              label="Incident Start Time (UTC)"
              icon={faBackwardStep}
            />
            <IncidentTimeField
              name="incidentEndedAt"
              flagName="incidentEndedAtManual"
              wasManual={!!group?.incidentEndedAtManual}
              label="Incident End Time (UTC)"
              icon={faForwardStep}
              clearable
              emptyText="No end time. The incident shows as ongoing."
            />
          </>
        )}

        {/* <FormikInput name='locationName' label='Location' icon={faCompass} /> hide from UI */}

        <label>
          <span className="text-slate-600 dark:text-gray-400">
            Description:
          </span>
          <Field
            as="textarea"
            name="notes"
            className="focus-theme px-3 py-2 border border-slate-300 bg-slate-50 dark:bg-gray-900 rounded w-full min-h-36"
            placeholder="Write useful information for Report trackers to know to help them understand this incident"
          />
        </label>
      </FormikWithSchema>
    </>
  );
};

export default CreateEditIncidentForm;
