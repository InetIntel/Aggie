import { ReactNode, useState } from "react";
import {
  autoUpdate, flip, FloatingPortal, offset, Placement, safePolygon, shift, useClick, useDismiss,
  useFloating, useFocus, useHover, useInteractions, useRole,
} from "@floating-ui/react";
import { faCircleQuestion } from "@fortawesome/free-regular-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

interface TooltipProps {
  /** Text or markup shown in the tooltip. */
  content: ReactNode;
  /** Trigger element. Defaults to an outlined question-mark icon. */
  children?: ReactNode;
  /** Accessible name for the trigger button. */
  label?: string;
  placement?: Placement;
  className?: string;
  /**
   * Trigger element. Use "span" when the tooltip sits inside another button,
   * because HTML does not allow nested buttons.
   */
  as?: "button" | "span";
}

/**
 * Show help text on hover, focus, or tap. The tooltip renders in a portal,
 * so table headers and scroll containers do not clip it.
 */
export default function Tooltip({
  content,
  children,
  label = "More information",
  placement = "top",
  className = "",
  as = "button",
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const { refs, floatingStyles, context } = useFloating({
    open, onOpenChange: setOpen, placement, strategy: "fixed",
    whileElementsMounted: autoUpdate,
    middleware: [offset(8), flip(), shift({ padding: 8 })],
  });
  // safePolygon keeps the tooltip open while the pointer moves onto it, so links in it can be clicked.
  const hover = useHover(context, { delay: { open: 100 }, handleClose: safePolygon() });
  const focus = useFocus(context);
  const click = useClick(context);
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: "tooltip" });
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, click, dismiss, role]);

  const icon = children ?? <FontAwesomeIcon icon={faCircleQuestion} />;
  const triggerProps = {
    ref: refs.setReference,
    "aria-label": label,
    className: `inline-flex cursor-pointer items-center text-green-700 hover:text-green-800 dark:text-green-400 dark:hover:text-green-300 ${className}`,
    // Keep a click on the icon from also triggering a parent handler, such as a sort button.
    ...getReferenceProps({ onClick: (event) => event.stopPropagation() }),
  };

  return (
    <>
      {as === "button" ? (
        <button type="button" {...triggerProps}>
          {icon}
        </button>
      ) : (
        <span role="button" tabIndex={0} {...triggerProps}>
          {icon}
        </span>
      )}
      {open && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            // React bubbles portal events to the parent tree; stop a click here from reaching a parent sort button.
            {...getFloatingProps({ onClick: (event) => event.stopPropagation() })}
            className="z-[100] w-72 rounded-lg bg-slate-900 px-3 py-2 text-left text-xs font-normal leading-relaxed text-white shadow-lg"
          >
            {content}
          </div>
        </FloatingPortal>
      )}
    </>
  );
}
