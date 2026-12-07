// Help text for Direct / Indirect Population Coverage, shown in tooltips on the incident details page.

const IHR_URL = "https://ihr.live";

const COVERAGE_INTRO =
  "The population coverage combines two data sources, the estimated population for each AS and the paths from the Internet to these ASes.";

function CoverageHelp({ text }: { text: string }) {
  return (
    <>
      {COVERAGE_INTRO} {text}{" "}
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

export const DPC_HELP = (
  <CoverageHelp text="Direct Population Coverage (DPC) is the percentage of the population directly connected to this AS." />
);

export const IPC_HELP = (
  <CoverageHelp text="Indirect Population Coverage (IPC) is the percentage of the population that is reached via this AS but that is not directly connected to it." />
);
