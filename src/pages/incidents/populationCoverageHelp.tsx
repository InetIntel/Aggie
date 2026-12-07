// Help text for Direct / Indirect Population Coverage, shown in tooltips on the incident details page.
// *_HELP is for the per-ASN table headers. *_TOTAL_HELP is for the incident totals.

const IHR_URL = "https://ihr.live";

const COVERAGE_INTRO =
  "The population coverage combines two data sources, the estimated population for each AS and the paths from the Internet to these ASes.";

// Render help text followed by the "Learn More." link.
function CoverageHelp({ text }: { text: string }) {
  return (
    <>
      {text}{" "}
      <a
        href={IHR_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-green-300 hover:text-green-200"
      >
        Learn More.
      </a>
    </>
  );
}

const DPC_TEXT =
  "Direct Population Coverage (DPC) is the percentage of the population directly connected to this AS.";
const IPC_TEXT =
  "Indirect Population Coverage (IPC) is the percentage of the population that is reached via this AS but that is not directly connected to it.";

export const DPC_HELP = <CoverageHelp text={`${COVERAGE_INTRO} ${DPC_TEXT}`} />;

export const IPC_HELP = <CoverageHelp text={`${COVERAGE_INTRO} ${IPC_TEXT}`} />;

export const DPC_TOTAL_HELP =
  "This value is the sum of the DPC of all impacted ASNs in this incident.";

export const IPC_TOTAL_HELP =
  "This value is the highest IPC of any one impacted ASN in this incident.";
