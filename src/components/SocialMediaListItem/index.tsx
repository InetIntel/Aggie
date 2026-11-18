import TagBadge from "../Tags/TagBadge";
import type { Tag } from "../../api/tags/types";
import {
  faXmark,
  faExclamationTriangle,
  faRetweet,
  faDotCircle,
  faImages,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useQuery } from "@tanstack/react-query";
import { Report } from "../../api/reports/types";
import { getTags } from "../../api/tags";
import { formatText } from "../../utils/format";
import { detectTextDirection } from "../../utils/format";
import { formatDateTime, formatTime, UserPreferences } from "../../utils/dateFormat";
import { useFormatters } from "../../utils/useFormatters";
import AggieToken from "../AggieToken";
import DateTime from "../DateTime";
import {
  parseContentType,
  sanitize,
  signalToNameColor,
  SIGNAL_BADGE_CLASS,
} from "../SocialMediaPost/reportParser";
import SocialMediaIcon from "../SocialMediaPost/SocialMediaIcon";
import { parseQuoteRetweet, tweetImages } from "../SocialMediaPost/TwitterPost";
import { parseYoutube } from "../SocialMediaPost/YoutubePost";
import { getReportImages } from "../SocialMediaPost/mediaAttachments";


interface IProps {
  report: Report;
  header?: React.ReactNode;
  headerClassName?: string;
}

const SocialMediaListItem = ({ report, header, headerClassName }: IProps) => {
  const { prefs } = useFormatters();
  const contentType = parseContentType(report);
  const { imagePreview, imagesCount } = renderImage(contentType, report);
  const [signal, bgColor] = signalToNameColor(report?.metadata?.rawAPIResponse?.rawEvent?.datasource);
  const { data: allTags } = useQuery(["tags"], getTags, { staleTime: 40000 });
  const reportTags = (report.smtcTags || [])
    .map((id) => allTags?.find((t) => t._id === id))
    .filter((tag): tag is Tag => !!tag);
  return (
    <>
      <header className='flex justify-between mb-2 relative '>
        <div
          className={`flex flex-wrap gap-1 text-xs items-center ${headerClassName}`}
        >
          <span className='text-slate-600 dark:text-gray-400'>
            <SocialMediaIcon mediaKey={report._media[0]} />
          </span>
          <h1 className='text-sm text-black font-medium dark:text-gray-300'>
            {renderAuthor(contentType, report)}
          </h1>
          {reportTags.map((tag) => <TagBadge key={tag._id} tag={tag} />)}
          {signal && (
            <AggieToken className={`${bgColor} ${SIGNAL_BADGE_CLASS}`}>
              {signal}
            </AggieToken>
          )}
          {report.irrelevant && report.irrelevant === "true" && (
            <AggieToken variant='light:red' icon={faXmark} className='text-xs'>
              Ignore
            </AggieToken>
          )}
          {report.irrelevant && report.irrelevant === "false" && (
            <AggieToken
              variant='light:green'
              icon={faDotCircle}
              className='text-xs'
            >
              Investigate
            </AggieToken>
          )}
        </div>
        {header || (
          <div className='text-xs '>
            <DateTime dateString={report.authoredAt} />
          </div>
        )}
      </header>
      <div className='flex gap-1 justify-between '>
        <div className='flex gap-2 flex-1 max-w-prose'>
          {renderText(contentType, report, prefs)}
        </div>
        {imagePreview && (
          <div className='w-24 h-24 flex-0 justify-self-end relative'>
            <img
              loading='lazy'
              src={imagePreview}
              className='w-full rounded h-full object-cover bg-slate-100 dark:bg-gray-700 border border-slate-200 '
              alt='image preview'
            />
            <p className='absolute bottom-1 right-1 px-1 rounded-sm bg-black/75 dark:bg-white/60 text-xs text-white dark:text-gray-300 '>
              <FontAwesomeIcon icon={faImages} /> {imagesCount}
            </p>
          </div>
        )}
      </div>
    </>
  );
};

export default SocialMediaListItem;

function twitterParsing(report: Report) {
  const rawPostData = (report.metadata.rawAPIResponse.attributes as any)
    ?.post_data;

  const data = parseQuoteRetweet(rawPostData);

  return data;
}

function renderAuthor(
  type: ReturnType<typeof parseContentType>,
  report: Report
) {
  switch (type) {
    case "ioda":
      return "IODA";
    case "cloudflare":
      return report?.metadata?.rawAPIResponse?.dataSource;
    case "ooni":
      return "OONI";
    case "atlas":
      return "RIPE Atlas";
    case "mastodon":
      return report.metadata.accountHandle || report.author;
    default:
      return report.author;
  }
}
function renderImage(
  type: ReturnType<typeof parseContentType>,
  report: Report
) {
  if (type.includes("twitter")) {
    const results = tweetImages(
      (report.metadata.rawAPIResponse.attributes as any)?.post_data
    );
    if (results && results.length > 0) {
      const imagePreview = results[0].url;
      return { imagePreview, imagesCount: results.length };
    }
    const { imagePreview, imagesCount } = twitterParsing(report);
    return { imagePreview: imagePreview?.url, imagesCount };
  }
  if (type.includes("youtube")) {
    const imagePreview = (report.metadata?.rawAPIResponse?.attributes as any)
      ?.thumbnail_url;
    const imagesCount = imagePreview ? 1 : 0;
    return { imagePreview, imagesCount };
  }
  const images = getReportImages(report);
  const imagePreview = images[0]?.previewUrl;
  const imagesCount = images.length;
  return { imagePreview, imagesCount };
}
function renderText(
  type: ReturnType<typeof parseContentType>,
  report: Report,
  prefs: UserPreferences
) {
  switch (type) {
    case "twitter:quoteRetweet": {
      const data = twitterParsing(report);

      return (
        <>
          <div className='grid place-items-center shrink-0 text-slate-600 dark:text-gray-400'>
            <FontAwesomeIcon icon={faRetweet} />
          </div>
          <div className=' max-h-[10em] grow min-w-0 text-black dark:text-gray-300'>
            <p className='font-medium text-sm'>{data.author?.name}</p>
            <p
              dir={detectTextDirection(data.content)}
              className='text-black line-clamp-2 mb-1 post-text dark:text-gray-300'
            >
              {formatText(data.content)}
            </p>

            <div className='border border-slate-300 rounded-lg py-2 px-3 '>
              <p className='font-medium text-sm'>
                {data.innerPost.author?.name}
              </p>
              <p
                dir={detectTextDirection(data.innerPost.content)}
                className='line-clamp-2 post-text'
              >
                {formatText(data.innerPost.content)}
              </p>
            </div>
          </div>
        </>
      );
    }
    case "twitter:retweet":
      twitterParsing(report);

      return (
        <>
          <div className='grid place-items-center shrink-0 text-slate-600 dark:text-gray-400'>
            <FontAwesomeIcon icon={faRetweet} />
          </div>
          <p
            dir={detectTextDirection(report.content)}
            className=' text-black max-h-[10em] line-clamp-4 grow min-w-0 post-text dark:text-gray-300'
          >
            {formatText(report.content)}
          </p>
        </>
      );
    case "twitter:quote": {
      const data = twitterParsing(report);

      return (
        <>
          <div className=' max-h-[10em] grow min-w-0 text-black dark:text-gray-300'>
            <p
              dir={detectTextDirection(report.content)}
              className='text-black line-clamp-2 mb-1 post-text dark:text-gray-300'
            >
              {formatText(report.content)}
            </p>

            <div className='border border-slate-300 rounded-lg py-2 px-3 '>
              <p className='font-medium text-sm'>{data.author?.name}</p>
              <p dir={detectTextDirection(data.content)} className='line-clamp-2 post-text'>
                {formatText(data.content)}
              </p>
            </div>
          </div>
        </>
      );
    }
    case "twitter":
      twitterParsing(report);
      return (
        <p
            dir={detectTextDirection(report.content)}
            className=' text-black max-h-[10em] line-clamp-4 grow min-w-0 post-text dark:text-gray-300'
          >
          {formatText(report.content)}
        </p>
      );

    // case "truthsocial":
    //   return (
    //     <p
    //       className='truthsocial text-black line-clamp-4'
    //       dangerouslySetInnerHTML={{
    //         __html: sanitize(report.content),
    //       }}
    //     ></p>
    //   );
    // case "youtube":
    //   const { title, description } = parseYoutube(report);
    //   return (
    //     <p className=' text-black max-h-[10em] line-clamp-4'>
    //       <span className=''>{title} </span>
    //     </p>
    //   );
    // case "RSS":
    //   const rawData = report?.metadata?.rawAPIResponse as any;
    //   return (
    //     <div>
    //       {rawData?.title && (
    //         <p className='text-black font-medium'>{rawData?.title}</p>
    //       )}
    //       <p className=' text-black max-h-[10em] line-clamp-2'>
    //         {formatText(report.content)}
    //       </p>
    //     </div>
    //   );
    case "ioda": {
      const iodaRaw = report?.metadata?.rawAPIResponse;
      const rawStart = iodaRaw?.rawEvent?.start;
      const start = new Date(rawStart * 1000); // Convert to milliseconds

      // While the outage is ongoing, `rawEvent.duration` only runs up to the last
      // fetch, so deriving an end from it would show a fake, creeping end time.
      if (iodaRaw?.isOngoing) {
        return (
          <p className="dark:text-gray-300">
            {report?.author}<br />
            {formatDateTime(start, prefs)} to Present
          </p>
        );
      }

      const rawDuration = iodaRaw?.rawEvent?.duration;
      const end = new Date((rawStart + rawDuration) * 1000);
      const sameDay = start.toDateString() === end.toDateString();
      return (
        <p className="dark:text-gray-300">
          {report?.author}<br />
          {formatDateTime(start, prefs)} to{" "}
          {sameDay ? formatTime(end, prefs) : formatDateTime(end, prefs)}
        </p>
      );
    }
    case "cloudflare":
      const endDate =
        report?.metadata?.rawAPIResponse?.rawEvent?.endDate || "now";
      return (
        <p className="dark:text-gray-300">
          {report?.author}<br />
          {formatDateTime(report?.authoredAt, prefs)} to{" "}
          {endDate === "now" ? "now" : formatDateTime(endDate, prefs)}
        </p>
      );
    case "atlas": {
      const raw = report?.metadata?.rawAPIResponse;
      const ended = report?.outageEndedAt;
      return (
        <p
          dir={detectTextDirection(report.content)}
          className='text-black max-h-[10em] line-clamp-4 grow min-w-0 post-text dark:text-gray-300'
        >
          {formatText(report.content)}
          {raw?.kind === "run_summary" && raw?.bucketStart && (
            <> Run at {formatDateTime(new Date(raw.bucketStart * 1000).toISOString(), prefs)}.</>
          )}
          {raw?.kind !== "run_summary" && report.outageStartedAt && (
            <> Since {formatDateTime(report.outageStartedAt, prefs)}{ended ? <>, ended {formatDateTime(ended, prefs)}</> : ", ongoing"}.</>
          )}
        </p>
      );
    }
    case "ooni": {
      const windowEnd = report?.metadata?.rawAPIResponse?.windowEnd;
      return (
        <p
          dir={detectTextDirection(report.content)}
          className='text-black max-h-[10em] line-clamp-4 grow min-w-0 post-text dark:text-gray-300'
        >
          {formatText(report.content)}
          {windowEnd && <> measured at {formatDateTime(windowEnd, prefs)}.</>}
        </p>
      );
    }
    default:
      return (
        <p
            dir={detectTextDirection(report.content)}
            className=' text-black max-h-[10em] line-clamp-4 grow min-w-0 post-text dark:text-gray-300'
          >
          {formatText(report.content)}
        </p>
      );
  }
}
