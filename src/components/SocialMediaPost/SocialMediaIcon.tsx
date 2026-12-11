import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faMastodon,
  faTwitter,
  faTelegram,
  faCloudflare,
  type IconDefinition as BrandsDef,
} from "@fortawesome/free-brands-svg-icons";
import { faQuestionCircle } from "@fortawesome/free-regular-svg-icons";
import { faSatelliteDish } from "@fortawesome/free-solid-svg-icons";
import { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import ooniLogo from "./ooni-logo.png";

const mediaIcons: Record<string, IconDefinition | BrandsDef> = {
  // tiktok: faTiktok,
  // instagram: faInstagram,
  // youtube: faYoutube,
  // RSS: faRss,
  // facebook: faFacebook,
  // truthsocial: faQuestionCircle,
  twitter: faTwitter,
  telegram: faTelegram,
  telegramBot: faTelegram,
  telegramUser: faTelegram,
  mastodon: faMastodon,
  ioda: faQuestionCircle,
  cloudflare: faCloudflare,
  atlas: faSatelliteDish,
};

const SocialMediaIcon = ({
  mediaKey,
}: {
  mediaKey: string | undefined;
}) => {
  if (!!mediaKey && mediaKey in mediaIcons) {
    if (mediaKey === "ioda") {
      return <img src="https://ioda.inetintel.cc.gatech.edu/icon-32-new.png"
        alt="IODA-icon"
        style={{
          boxSizing: "content-box",
          display: "inline-block",
          height: "1.125em",
          overflow: "visible",
          verticalAlign: "-0.125em"
        }} />;
    }
    //@ts-ignore
    return <FontAwesomeIcon icon={mediaIcons[mediaKey]} />;
  }
  if (mediaKey === "ooni") {
    return (
      <img
        src={ooniLogo}
        alt="OONI logo"
        style={{
          boxSizing: "content-box",
          display: "inline-block",
          height: "1.125em",
          width: "1.125em",
          overflow: "visible",
          verticalAlign: "-0.125em",
          borderRadius: "50%",
          objectFit: "cover",
        }}
      />
    );
  }
  return <FontAwesomeIcon icon={faQuestionCircle} />;
};

export default SocialMediaIcon;
