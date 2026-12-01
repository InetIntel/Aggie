import { ActionPermission } from "../utils/permissions";
import { usePermission } from "../hooks/usePermission";
import PermissionHint from "./PermissionHint";
import { Switch } from "@headlessui/react";

interface IProps {
  permission?: ActionPermission;
  checked: boolean;
  onChange: () => void;
  label?: string;
  disabled?: boolean;
  // New components use variant='green' (the small green toggle).
  variant?: "blue" | "green";
}
const AggieSwitch = ({
  permission,
  checked,
  onChange,
  label = "turn on or off",
  disabled = false,
  variant = "blue",
}: IProps) => {
  const allowed = usePermission(permission);
  const green = variant === "green";
  return (
    <PermissionHint denied={!allowed}>
    <Switch
      checked={checked}
      onChange={onChange}
      disabled={disabled || !allowed}
      className={`${
        green
          ? `${checked ? "bg-[#168b40]" : "bg-gray-200"} h-[19px] w-[37px] border-[#b8d9c3]`
          : `${checked ? "bg-blue-600 dark:bg-blue-600 dark:saturate-[0.7]" : "bg-gray-200"} h-6 w-11 border-slate-300`
      } relative inline-flex items-center rounded-full border disabled:pointer-events-none disabled:opacity-75`}
    >
      <span className='sr-only'>{label}</span>
      <span
        className={`${
          green
            ? `${checked ? "translate-x-[20px]" : "translate-x-[3px]"} h-[13px] w-[13px] bg-white border-[#d0d8e0]`
            : `${checked ? "translate-x-6" : "translate-x-1"} h-4 w-4 bg-white dark:bg-gray-800 border-slate-400`
        } inline-block transform rounded-full transition border`}
      />
    </Switch>
    </PermissionHint>
  );
};

export default AggieSwitch;
