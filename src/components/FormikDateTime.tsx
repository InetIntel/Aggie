import { faExclamationTriangle } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { IconProp } from "@fortawesome/fontawesome-svg-core";
import React from "react";
import { useField } from "formik";

interface IProps {
  name: string;
  label?: string;
  icon?: IconProp;
  // Show a "Clear" button that sets the value to "" (no date).
  clearable?: boolean;
  // Text shown under the input when no date is set.
  emptyText?: string;
  // Extra content shown under the input.
  hint?: React.ReactNode;
  // Called after the user changes the value (input or Clear).
  onUserChange?: (value: string) => void;
}
const FormikDateTime = ({ name, label, icon, clearable, emptyText, hint, onUserChange }: IProps) => {
  const [, meta, helpers] = useField(name);
  const { value } = meta;
  const { setValue, setTouched } = helpers;
  const inputValue = value ? value.toString().slice(0, 16) : "";
  return (
    <div className='flex flex-col gap-1 text-slate-600 dark:text-gray-400'>
      <div className='flex items-center justify-between gap-2'>
        <label htmlFor={name}>
          {icon && <FontAwesomeIcon icon={icon} />} {label ? label : name}
        </label>
        {clearable && inputValue && (
          <button
            type='button'
            onClick={() => {
              setValue("");
              setTouched(true, false);
              onUserChange?.("");
            }}
            className='text-sm text-slate-500 hover:text-slate-800 dark:hover:text-gray-200 underline'
          >
            Clear
          </button>
        )}
      </div>

      <input
        id={name}
        name={name}
        type='datetime-local'
        value={inputValue}
        onChange={(e) => {
          const next = e.target.value ? e.target.value + ":00.000Z" : "";
          setValue(next);
          onUserChange?.(next);
        }}
        className='px-3 py-2 focus-theme rounded border border-slate-300 bg-slate-50 dark:bg-gray-900 text-black dark:text-gray-300'
      />
      {!inputValue && emptyText ? (
        <p className='text-sm text-slate-500 dark:text-gray-500 ml-1'>{emptyText}</p>
      ) : null}
      {hint}
      {meta.touched && meta.error ? (
        <p className='text-orange-600 my-1 ml-1 inline-flex gap-1 items-center text-sm'>
          <FontAwesomeIcon icon={faExclamationTriangle} size='sm' />
          {meta.error}
        </p>
      ) : null}
    </div>
  );
};
export default FormikDateTime;
