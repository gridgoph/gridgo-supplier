import { SvgXml } from "react-native-svg";

// GRIDGO's shop setup artwork. The example is never used as a shop's actual photo.
const icons = {
  hours: `<svg viewBox="0 0 44 44"><g fill="#fff" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-8 22 22)"> <circle cx="22" cy="22" r="19" fill="#FFDE58" /> <circle cx="22" cy="22" r="14" /> <path d="M22 13v9l7 4" stroke-width="3.5" fill="none" /> <circle cx="22" cy="22" r="1.5" fill="#1A1A1A" /> </g></g></svg>`,
  prices: `<svg viewBox="0 0 44 44"><g fill="#fff" stroke="#1A1A1A" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(8 22 22)"> <path d="M8 6h28v33l-7-4-7 4-7-4-7 4Z" /> <path d="M6 6h32" stroke-width="4" /> <path d="M13 27h18m-18 5h10" stroke-width="2" /> <circle cx="22" cy="16" r="9.2" fill="#FFDE58" /> <path d="M20 21V11h3a3.4 3.4 0 0 1 0 6.8h-3M17 14h11m-11 2h11" fill="none" stroke-width="1.6" /> </g></g></svg>`,
  payoutQr: `<svg viewBox="0 0 44 44"><g fill="#fff" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="38" height="28" rx="5" fill="#FFDE58"/><path d="M4 16h36v5H4Z" fill="#1A1A1A"/><path d="M10 29h9"/></g></svg>`,
  photo: `<svg viewBox="0 0 44 44"><g fill="#fff" stroke="#1A1A1A" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-6 22 22)"> <rect x="4" y="4" width="36" height="36" rx="3" /> <circle cx="29" cy="14" r="4" fill="#FFDE58" /> <path d="m9 26 8-10 9 10 5-5 4 6v5H9Z" fill="#FFDE58" /> </g></g></svg>`,
};

export function SetupIcon({ name, size = 36 }: { name: keyof typeof icons; size?: number }) {
  return <SvgXml xml={icons[name]} width={size} height={size} accessible={false} />;
}

const example = `<svg viewBox="0 0 320 200">
  <path fill="#a8dfe6" d="M0 0H320V200H0Z"/>
  <path fill="#b78059" d="M0 43L41 52V0H275V35L320 23V166H0Z"/>
  <path fill="#fff0cf" d="M33 0H280V164H33Z"/>
  <path fill="#b4a388" d="M0 61H32V155H0M280 51L320 40V153H280M33 74H280V90H33"/>
  <path fill="#495553" d="M0 77H24V154H0M294 65H320V152H294M58 74H260V163H58"/>
  <path fill="#273839" d="M66 86H251V161H66Z"/>
  <path fill="#5a8683" d="M70 94H178V152H70M226 92H249V154H226"/>
  <path fill="#a0c4bb" d="M70 99L154 92L70 135M226 104L249 97V116L226 135"/>
  <path fill="#efcd99" d="M188 102H219V137H188M73 136H177V152H73"/>
  <path fill="#1f3336" d="M185 114H218V119H185M182 127H214V134H182M118 90H122V156H118"/>
  <path fill="#fff9eb" d="M80 108H101V134H80M105 115H114V134H105M131 104H157V132H131M186 136H219V140H186"/>
  <path fill="#f66c42" d="M83 121L91 112L98 121V127H83M132 118L155 111V126H132"/>
  <path fill="none" stroke="#ffffdb" stroke-width="2" d="M192 97h17M222 124v10"/>
  <path fill="#ffde58" d="M159 111h16v16h-16z"/>
  <path stroke="#1a1a1a" stroke-width="3" stroke-linecap="round" stroke-dasharray=".01 4" d="M163 115h9m-9 4h9m-9 4h9"/>
  <path fill="#795332" d="M43 36H272V78H43Z"/>
  <path fill="#ffde58" d="M43 31H272V73H43Z"/>
  <path fill="#1a1a1a" d="M141 68L153 36H165L178 68H167L165 62H153L151 68ZM155 55H163L159 43Z"/>
  <path fill="#ec9e25" d="M44 73H272L288 87H25Z"/>
  <path fill="#ffc738" d="M25 87H288V94H25ZM44 72H75L62 86H26M102 72H132L127 86H94M161 72H187L191 86H160M214 72H241L253 86H222"/>
  <path fill="none" stroke="#343e3c" d="M0 2Q147 43 320 2M0 15Q150 47 320-4M0 25L320 6"/>
  <path fill="#355c45" d="M0 1L41 4L28 9L56 21L39 18L49 32L20 14L23 27L0 14M320 10L277 5L286 16L263 15L294 26L274 30L307 33L298 54L320 38"/>
  <path fill="#dcd0b8" d="M0 160H320V200H0Z"/>
  <path fill="#817f70" d="M0 179H320V200H0M25 160H254L188 175H0M70 161L49 167H221L229 161"/>
  <path fill="#504d46" d="M0 179H320V183H0M44 166H207V170H44"/>
  <path fill="none" stroke="#6e877f" d="M71 141H175M106 120H114M106 124H114M133 129H150M192 108H217M192 111H217M188 144H218M188 147H215"/>
  <path fill="#ece3c7" d="M196 104h22v4h-22M189 120h19v6h-19M188 142h29v8h-29"/>
  <path fill="none" stroke="#76827c" d="M190 145h26M191 148h20M191 123h15"/>
  <path fill="#192c34" d="M39 68h4v12h-4M272 68h4v11h-4M177 93h4v67h-4M217 94h5v66h-5"/>
  <path fill="#fff6ca" opacity=".25" d="M69 94H73V149H69M124 94H127V149H124M233 95H242L230 145H226"/>
  <path fill="none" stroke="#fce393" stroke-width="2" d="M25 87H287M47 31H271M58 85L70 74M222 85L214 74"/>
  <path fill="#211826" opacity=".23" d="M25 94H290L261 111H141L175 98H43M31 95H58V155L31 163M218 166L259 161L284 164L266 169M49 168L100 164L38 163M224 180L281 174L315 178M277 135L302 98H320V146L268 164"/>
  <path fill="none" stroke="#c6b89e" d="M132 174L124 179M283 169L311 179M0 41L29 49"/>
  <path fill="#fff6ca" opacity=".25" d="M1 189L192 185L162 192L0 198M250 32H268L223 73H204"/>
  <g transform="translate(49 150)">
  <path fill="#356447" d="M0 2Q-4-21-26-27Q-18-13 0-5Q-25-16-28-7Q-10-2-3 0Q-24-3-19 9L0 1Q22-3 24-17Q12-16 3-4Q18-20 10-34Q-3-18 0 2"/>
  <path fill="#86a449" d="M1 3Q-18-14-11-36Q1-28 1 3Q5-28 28-27Q8-14 1 3"/>
  <path fill="#aa5031" d="M-12 0h24L8 18H-8Z"/>
  <path fill="#ef9361" d="M-13 0H4L0 17H-8Z"/>
  </g>
  <g transform="translate(257 148)">
  <path fill="#356447" d="M0 2Q-4-21-26-27Q-18-13 0-5Q-25-16-28-7Q-10-2-3 0Q-24-3-19 9L0 1Q22-3 24-17Q12-16 3-4Q18-20 10-34Q-3-18 0 2"/>
  <path fill="#86a449" d="M1 3Q-18-14-11-36Q1-28 1 3Q5-28 28-27Q8-14 1 3"/>
  <path fill="#aa5031" d="M-12 0h24L8 18H-8Z"/>
  <path fill="#ef9361" d="M-13 0H4L0 17H-8Z"/>
  </g>
  <g transform="translate(-8 0)">
  <path fill="none" stroke="#283435" stroke-width="3" d="M259 163a13 13 0 1 0 0 .1M314 163a13 13 0 1 0 0 .1M250 147h9M290 139h-11"/>
  <path fill="none" stroke="#ba452d" stroke-width="2" d="M246 163l35-15-12 15h-23l12-14 11 14M258 150l-3-4M282 139l18 25"/>
  <path fill="none" stroke="#262f33" stroke-width="2" d="M242 162L250 164M266 165L272 161M297 163H303"/>
  </g>
</svg>`;

export function ShopfrontExample() {
  return <SvgXml xml={example} width="100%" height="100%" preserveAspectRatio="xMidYMid slice"
    accessibilityLabel="Example shopfront showing both the sign and the door" accessibilityRole="image" />;
}
