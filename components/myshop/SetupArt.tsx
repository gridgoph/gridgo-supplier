import { SvgXml } from "react-native-svg";

// Shop photo artwork from the preview design.
const icons = {
  photo: `<svg viewBox="0 0 44 44"><g fill="#fff" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-6 22 22)"> <rect x="4" y="4" width="36" height="36" rx="3" /> <circle cx="29" cy="14" r="4" fill="#FFDE58" /> <path d="m9 26 8-10 9 10 5-5 4 6v5H9Z" fill="#FFDE58" /> </g></g></svg>`,
};

export function SetupIcon({ name, size = 36 }: { name: keyof typeof icons; size?: number }) {
  return <SvgXml xml={icons[name]} width={size} height={size} accessible={false} />;
}
