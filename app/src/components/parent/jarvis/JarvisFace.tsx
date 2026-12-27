import { useId } from "react";
import "./portrait.css";
import { AssistantName } from "./Name";

export type JarvisMood = "idle" | "listening" | "thinking" | "speaking";
const LABEL: Record<JarvisMood, string> = { idle: "на зв’язку", listening: "слухає", thinking: "думає", speaking: "говорить" };

/** Self-contained portrait. Unique paint servers for the header and conversation. */
export function JarvisAvatar({ mood, className = "size-12" }: { mood: JarvisMood; className?: string }) {
  const prefix = useId();
  return (
    <svg aria-hidden="true" data-mood={mood} className={`ava-portrait flex-none ${className}`} viewBox="0 0 200 200">
      <defs>
        <linearGradient id={`${prefix}-sky`} x2=".85" y2="1"><stop stopColor="#182646"/><stop offset="1" stopColor="#479aa9"/></linearGradient>
        <radialGradient id={`${prefix}-skin`} cx=".56" cy=".36" r=".68"><stop stopColor="#ffdfc3"/><stop offset=".66" stopColor="#f6b596"/><stop offset="1" stopColor="#c26d5b"/></radialGradient>
        <linearGradient id={`${prefix}-hair`} x2=".8" y2=".4"><stop stopColor="#19172a"/><stop offset=".48" stopColor="#503041"/><stop offset="1" stopColor="#211b30"/></linearGradient>
        <linearGradient id={`${prefix}-coat`} x2="1" y2=".3"><stop stopColor="#36598b"/><stop offset=".55" stopColor="#162947"/><stop offset="1" stopColor="#1e4062"/></linearGradient>
        <clipPath id={`${prefix}-crop`}><circle cx="100" cy="100" r="99"/></clipPath>
      </defs>
      <g clipPath={`url(#${prefix}-crop)`}>
        <circle cx="100" cy="100" r="100" fill={`url(#${prefix}-sky)`}/>
        <circle cx="100" cy="106" r="81" stroke="#9cf8ee" strokeOpacity=".45" fill="none"/>
        <g className="ava-breathe">
          <path fill={`url(#${prefix}-hair)`} d="M22 182C54 132 17 30 86 16Q112 9 126 24C175 25 154 117 181 169L152 190Z"/>
          <path fill="#ea9c80" d="M78 121L122 121L125 150L150 162L100 201L53 160L75 150Z"/>
          <path fill="#aa554e" opacity=".64" d="M77 126L122 121L123 139Q102 160 76 145Z"/>
          <path fill={`url(#${prefix}-coat)`} d="M8 211Q14 167 52 158L74 147Q100 182 126 147L153 160Q188 166 194 211Z"/>
          <path fill="#101b36" d="M73 146Q100 168 127 146L132 176L100 207L68 176Z"/>
          <path fill="#47729b" d="M40 194L56 154L75 143L91 193L63 172L68 188ZM160 194L144 154L125 143L109 193L137 172L132 188Z"/>
          <path stroke="#94ffef" strokeWidth="2" d="M76 152L90 194M124 152L110 194"/>
          <circle cx="100" cy="177" r="4" fill="#a1fff5"/>
          <g className="ava-tilt">
            <path fill="#db8974" d="M61 84C40 68 47 112 62 111M139 84C160 68 153 112 138 111"/>
            <path fill={`url(#${prefix}-skin)`} d="M55 76C52 17 147 20 145 74L140 102C137 122 112 142 100 142S63 122 60 102Z"/>
            <path fill="#482539" d="M66 77Q75 65 93 76L91 79Q76 72 66 77M134 77Q125 65 107 76L109 79Q124 72 134 77"/>
            <g className="ava-eyes">
              <g>
                <path fill="#fff8ef" d="M67 86Q78 76 91 88Q78 97 67 86"/>
                <circle cx="79" cy="87" r="5.7" fill="#225865"/>
                <circle cx="79" cy="87" r="3.7" fill="#18192c"/>
                <circle cx="77" cy="85" r="1.6" fill="#fff"/>
                <path d="M64 82L69 84Q80 76 91 88Q78 79 69 88Z" fill="#362036"/>
              </g>
              <g transform="translate(200 0) scale(-1 1)">
                <path fill="#fff8ef" d="M67 86Q78 76 91 88Q78 97 67 86"/>
                <circle cx="79" cy="87" r="5.7" fill="#225865"/>
                <circle cx="79" cy="87" r="3.7" fill="#18192c"/>
                <circle cx="81" cy="85" r="1.6" fill="#fff"/>
                <path d="M64 82L69 84Q80 76 91 88Q78 79 69 88Z" fill="#362036"/>
              </g>
            </g>
            <path d="M99 88L95 103Q98 107 104 104" fill="none" stroke="#c97766" strokeWidth="1.7" strokeLinecap="round"/>
            <path d="M83 114Q94 113 97 112L100 113L103 112Q108 113 117 114Q101 133 83 114" fill="#c44e60"/>
            <g className="ava-lips"><path d="M83 114Q100 118 117 114Q100 123 83 114" fill="#67263f"/></g>
            <path d="M92 119Q100 123 108 119" fill="none" stroke="#ffad99" strokeWidth="1.5"/>
            <path fill={`url(#${prefix}-hair)`} d="M50 96Q34 19 96 15Q118 12 128 26Q166 23 149 100L143 87Q136 50 119 44C98 63 72 51 56 88Z"/>
            <path fill="none" stroke="#986055" strokeWidth="2" strokeLinecap="round" opacity=".6" d="M53 69Q73 32 110 31M66 57Q105 45 116 35M130 35Q144 43 146 63"/>
            <path fill={`url(#${prefix}-hair)`} d="M62 63C42 110 74 127 45 162Q53 147 47 123Q36 76 62 63M144 61Q166 133 147 149Q153 128 144 111Z"/>
            <circle cx="56" cy="110" r="3.5" fill="#9efff2"/><circle cx="144" cy="110" r="3.5" fill="#9efff2"/>
          </g>
        </g>
      </g>
    </svg>
  );
}

export function JarvisFace({ mood }: { mood: JarvisMood }) {
  return (
    <span className="flex items-center gap-2.5">
      <JarvisAvatar mood={mood} />
      <span className="leading-tight"><b className="block text-[15px]"><AssistantName /></b><span role="status" className="text-[13px] text-p-muted">{LABEL[mood]}</span></span>
    </span>
  );
}
