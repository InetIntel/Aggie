// Shared Tailwind classes for the Teams list and Team detail pages.
const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-aggie-secondary-500";

export const teamCardClass = "min-w-0 rounded-[10px] border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-600 dark:bg-gray-800";
export const teamMutedClass = "text-slate-600 dark:text-slate-300";
export const teamFieldClass = "flex min-w-0 flex-col gap-1 font-medium";
export const teamInputClass = `w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs font-normal leading-snug text-inherit placeholder:text-[#8292a9] disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-gray-800 focus:border-aggie-secondary-500/70 focus:outline-none focus:shadow-[0_0_6px_rgb(35_127_158/0.35)]`;
export const teamLinkClass = `text-green-800 hover:underline dark:text-[#69cd8d] ${focusRing}`;
export const teamChipClass = "inline-block rounded border border-[#aeb900] bg-[#e7ee94] px-1 py-0.5 text-[#4d5b25] dark:bg-[#455023] dark:text-[#e7ee94]";
export const teamErrorClass = "my-2.5 rounded-md border border-red-300 bg-red-50 px-3 py-2.5 text-red-700 dark:bg-[#451a1a] dark:text-red-200";

const buttonBase = `inline-flex items-center justify-center gap-1 border text-xs font-normal uppercase leading-[1.4] whitespace-nowrap enabled:hover:brightness-[.94] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:shrink-0 ${focusRing}`;
// Use with AggieButton `override` plus one of the color classes below.
export const teamButtonClass = `${buttonBase} min-h-[35px] rounded-[10px] px-2.5 py-2`;
export const teamButtonIcon = `${buttonBase} min-h-[30px] w-[30px] rounded-full p-1.5`;
export const teamButtonPrimary = "border-transparent bg-green-800 text-white";
export const teamButtonBlue = "border-transparent bg-aggie-secondary-500 text-white";
export const teamButtonDanger = "border-[#ff4d55] bg-transparent text-[#ff4d55]";

export const teamTableWrapClass = "relative overflow-x-auto rounded-[10px] border border-slate-300";
export const teamTableClass = "w-full table-fixed border-collapse text-left text-xs";
export const teamThClass = "whitespace-nowrap bg-slate-100 px-4 py-2.5 font-semibold uppercase tracking-wide text-slate-700 dark:bg-[#263244] dark:text-slate-300";
const cellBase = "border-t border-slate-200 align-middle [overflow-wrap:anywhere] dark:border-slate-600";
export const teamTdClass = `${cellBase} px-4 py-3`;
export const teamEmptyClass = `${cellBase} px-4 py-6 ${teamMutedClass}`;
