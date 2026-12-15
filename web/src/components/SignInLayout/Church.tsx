// The family's home church, drawn from a photo of its front.
export function Church() {
  return (
    <svg viewBox="0 0 600 420" focusable="false">
      <defs>
      <pattern id="church-lattice" width="6" height="6" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="var(--church-lattice)" />
      <rect x="1.5" y="1.5" width="3" height="3" fill="var(--church-lattice-hole)" />
      </pattern>
      <pattern id="church-curb" width="56" height="8" patternUnits="userSpaceOnUse">
      <rect width="28" height="8" fill="var(--flag-red)" />
      <rect x="28" width="28" height="8" fill="var(--curb-green)" />
      </pattern>
      </defs>
      <g transform="translate(44 0)">
      <rect x="372" y="93" width="136" height="5" fill="var(--church-cornice)" stroke="var(--church-outline)" strokeWidth="1" />
      <rect x="370" y="97" width="140" height="3" fill="var(--church-belfry-shade)" />
      <rect x="408" y="73" width="6" height="21" fill="var(--church-baluster)" stroke="var(--church-outline)" strokeWidth="1" />
      <rect x="424" y="73" width="6" height="21" fill="var(--church-baluster)" stroke="var(--church-outline)" strokeWidth="1" />
      <rect x="450" y="73" width="6" height="21" fill="var(--church-baluster)" stroke="var(--church-outline)" strokeWidth="1" />
      <rect x="466" y="73" width="6" height="21" fill="var(--church-baluster)" stroke="var(--church-outline)" strokeWidth="1" />
      <polygon points="408,63 472,63 492,70 388,70" fill="var(--church-cornice)" stroke="var(--church-outline)" strokeWidth="1" />
      <rect x="388" y="70" width="104" height="3.5" fill="var(--church-belfry-ledge)" />
      <rect x="398" y="73.5" width="84" height="2.5" fill="#000" opacity="0.12" />
      <rect x="431" y="59" width="18" height="5" fill="var(--church-cornice)" stroke="var(--church-outline)" strokeWidth="1" />
      <polygon points="431,60 440,24 440,60" fill="var(--church-spire)" />
      <polygon points="440,24 449,60 440,60" fill="var(--church-spire-shade)" />
      <rect x="377" y="99" width="126" height="123" fill="url(#church-lattice)" />
      <rect x="377" y="99" width="6" height="123" fill="var(--church-tower-frame)" />
      <rect x="497" y="99" width="6" height="123" fill="var(--church-tower-frame)" />
      <rect x="436" y="112" width="10" height="98" fill="var(--church-white)" />
      <rect x="404" y="136" width="74" height="10" fill="var(--church-white)" />
      <rect x="369" y="222" width="142" height="9" fill="var(--church-dark-wood)" />
      <rect x="392" y="231" width="100" height="175" fill="var(--church-stone)" />
      <rect x="458" y="231" width="7" height="140" fill="var(--church-mid-wood)" />
      </g>
      <polygon points="70,159 260,30 450,159 450,246 70,246" fill="var(--church-gable)" />
      <rect x="70" y="246" width="380" height="160" fill="var(--church-wall)" />
      <polyline points="76,166 260,40 444,166" fill="none" stroke="#000" strokeOpacity="0.06" strokeWidth="5" />
      <rect x="70" y="159" width="22" height="80" fill="var(--church-trim)" />
      <rect x="428" y="159" width="22" height="80" fill="var(--church-trim)" />
      <polygon points="46,162 260,8 474,162 474,172 260,28 46,172" fill="var(--church-dark-wood)" />
      <polyline points="46,172 260,28 474,172" fill="none" stroke="var(--church-mid-wood)" strokeWidth="2" />
      <circle cx="260" cy="150" r="9" fill="var(--church-trim)" />
      <circle cx="260" cy="150" r="6.5" fill="var(--church-oculus)" />
      <rect x="62" y="236" width="396" height="9" fill="var(--church-band)" />
      <rect x="66" y="245" width="388" height="5" fill="var(--church-wall-shade)" />
      <rect x="66" y="250" width="388" height="2" fill="#000" opacity="0.1" />
      <rect x="70" y="252" width="22" height="154" fill="var(--church-trim)" />
      <rect x="150" y="252" width="14" height="154" fill="var(--church-trim)" />
      <rect x="210" y="252" width="14" height="154" fill="var(--church-trim)" />
      <rect x="296" y="252" width="14" height="154" fill="var(--church-trim)" />
      <rect x="356" y="252" width="14" height="154" fill="var(--church-trim)" />
      <rect x="428" y="252" width="22" height="154" fill="var(--church-trim)" />
      <circle cx="217" cy="312" r="4" fill="var(--church-ornament)" stroke="var(--church-trim)" strokeWidth="1.5" />
      <circle cx="303" cy="312" r="4" fill="var(--church-ornament)" stroke="var(--church-trim)" strokeWidth="1.5" />
      <rect x="106.0" y="300" width="30" height="106" fill="var(--church-dark-wood)" />
      <path d="M110.0 306 H119 V340 H110.0Z M123 306 H132.0 V340 H123Z" fill="none" stroke="var(--church-mid-wood)" strokeWidth="1.2" />
      <path d="M103 300 A18 18 0 0 1 139 300 Z" fill="var(--church-trim)" />
      <path d="M106 300 A15 15 0 0 1 136 300 Z" fill="var(--church-glass)" stroke="var(--church-wood)" strokeWidth="1.6" />
      <path d="M121 300 L107.1 294.3" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M121 300 L110.4 289.4" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M121 300 L115.3 286.1" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M121 300 L121.0 285.0" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M121 300 L126.7 286.1" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M121 300 L131.6 289.4" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M121 300 L134.9 294.3" stroke="var(--church-wood)" strokeWidth="1.3" />
      <rect x="240.0" y="297" width="40" height="109" fill="var(--church-dark-wood)" />
      <path d="M244.0 303 H258 V337 H244.0Z M262 303 H276.0 V337 H262Z" fill="none" stroke="var(--church-mid-wood)" strokeWidth="1.2" />
      <path d="M235 297 A25 25 0 0 1 285 297 Z" fill="var(--church-trim)" />
      <path d="M238 297 A22 22 0 0 1 282 297 Z" fill="var(--church-glass)" stroke="var(--church-wood)" strokeWidth="1.6" />
      <path d="M260 297 L239.7 288.6" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M260 297 L244.4 281.4" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M260 297 L251.6 276.7" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M260 297 L260.0 275.0" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M260 297 L268.4 276.7" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M260 297 L275.6 281.4" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M260 297 L280.3 288.6" stroke="var(--church-wood)" strokeWidth="1.3" />
      <rect x="249" y="278" width="22" height="19" fill="var(--church-white)" />
      <rect x="257" y="279" width="6" height="17" fill="var(--church-wood-deep)" />
      <rect x="251" y="285" width="18" height="5" fill="var(--church-wood-deep)" />
      <rect x="384.0" y="300" width="30" height="106" fill="var(--church-dark-wood)" />
      <path d="M388.0 306 H397 V340 H388.0Z M401 306 H410.0 V340 H401Z" fill="none" stroke="var(--church-mid-wood)" strokeWidth="1.2" />
      <path d="M381 300 A18 18 0 0 1 417 300 Z" fill="var(--church-trim)" />
      <path d="M384 300 A15 15 0 0 1 414 300 Z" fill="var(--church-glass)" stroke="var(--church-wood)" strokeWidth="1.6" />
      <path d="M399 300 L385.1 294.3" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M399 300 L388.4 289.4" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M399 300 L393.3 286.1" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M399 300 L399.0 285.0" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M399 300 L404.7 286.1" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M399 300 L409.6 289.4" stroke="var(--church-wood)" strokeWidth="1.3" />
      <path d="M399 300 L412.9 294.3" stroke="var(--church-wood)" strokeWidth="1.3" />
      <rect x="28" y="400" width="544" height="12" fill="var(--church-step)" />
      <rect x="28" y="400" width="544" height="2" fill="#000" opacity="0.08" />
      <rect x="46" y="339" width="98" height="61" fill="var(--church-stone)" />
      <rect x="51" y="350" width="88" height="38" fill="var(--church-white)" />
      <rect x="54.3" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="66.9" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="79.4" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="92.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="104.6" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="117.1" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="129.7" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <path d="M46 322 H144 M46 337 H144" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M50 322 V339 M56 322 V339 M62 322 V339 M68 322 V339 M74 322 V339 M80 322 V339 M86 322 V339 M92 322 V339 M98 322 V339 M104 322 V339 M110 322 V339 M116 322 V339 M122 322 V339 M128 322 V339 M134 322 V339 M140 322 V339" stroke="var(--church-ink)" strokeWidth="1.2" />
      <rect x="156" y="339" width="66" height="61" fill="var(--church-stone)" />
      <rect x="161" y="350" width="56" height="38" fill="var(--church-white)" />
      <rect x="165.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="179.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="193.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="207.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <path d="M156 322 H222 M156 337 H222" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M160 322 V339 M166 322 V339 M172 322 V339 M178 322 V339 M184 322 V339 M190 322 V339 M196 322 V339 M202 322 V339 M208 322 V339 M214 322 V339 M220 322 V339" stroke="var(--church-ink)" strokeWidth="1.2" />
      <rect x="234" y="320" width="52" height="80" fill="none" stroke="var(--church-ink)" strokeWidth="2.5" />
      <path d="M234 344 H286 M234 376 H286" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M239 320 V400 M244 320 V400 M249 320 V400 M254 320 V400 M259 320 V400 M264 320 V400 M269 320 V400 M274 320 V400 M279 320 V400 M284 320 V400 M260.0 320 V400" stroke="var(--church-ink)" strokeWidth="1.3" />
      <rect x="298" y="339" width="72" height="61" fill="var(--church-stone)" />
      <rect x="303" y="350" width="62" height="38" fill="var(--church-white)" />
      <rect x="306.2" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="318.6" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="331.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="343.4" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="355.8" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <path d="M298 322 H370 M298 337 H370" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M302 322 V339 M308 322 V339 M314 322 V339 M320 322 V339 M326 322 V339 M332 322 V339 M338 322 V339 M344 322 V339 M350 322 V339 M356 322 V339 M362 322 V339 M368 322 V339" stroke="var(--church-ink)" strokeWidth="1.2" />
      <rect x="382" y="320" width="34" height="80" fill="none" stroke="var(--church-ink)" strokeWidth="2.5" />
      <path d="M382 344 H416 M382 376 H416" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M387 320 V400 M392 320 V400 M397 320 V400 M402 320 V400 M407 320 V400 M412 320 V400 M399.0 320 V400" stroke="var(--church-ink)" strokeWidth="1.3" />
      <rect x="428" y="339" width="36" height="61" fill="var(--church-stone)" />
      <rect x="433" y="350" width="26" height="38" fill="var(--church-white)" />
      <rect x="436.5" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="449.5" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <path d="M428 322 H464 M428 337 H464" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M432 322 V339 M438 322 V339 M444 322 V339 M450 322 V339 M456 322 V339 M462 322 V339" stroke="var(--church-ink)" strokeWidth="1.2" />
      <rect x="476" y="320" width="34" height="80" fill="none" stroke="var(--church-ink)" strokeWidth="2.5" />
      <path d="M476 344 H510 M476 376 H510" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M481 320 V400 M486 320 V400 M491 320 V400 M496 320 V400 M501 320 V400 M506 320 V400 M493.0 320 V400" stroke="var(--church-ink)" strokeWidth="1.3" />
      <rect x="522" y="339" width="34" height="61" fill="var(--church-stone)" />
      <rect x="527" y="350" width="24" height="38" fill="var(--church-white)" />
      <rect x="530.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <rect x="542.0" y="356" width="6" height="26" rx="3" fill="var(--church-iron)" />
      <path d="M522 322 H556 M522 337 H556" stroke="var(--church-ink)" strokeWidth="2" />
      <path d="M526 322 V339 M532 322 V339 M538 322 V339 M544 322 V339 M550 322 V339" stroke="var(--church-ink)" strokeWidth="1.2" />
      <rect x="34" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="32" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="37.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="144" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="142" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="147.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="222" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="220" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="225.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="286" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="284" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="289.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="370" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="368" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="373.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="416" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="414" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="419.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="464" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="462" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="467.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="510" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="508" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="513.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="556" y="310" width="12" height="90" fill="var(--church-pillar)" />
      <rect x="554" y="308" width="16" height="5" fill="var(--church-trim)" />
      <rect x="559.5" y="304" width="5" height="5" fill="var(--church-pillar-cap)" />
      <rect x="0" y="412" width="600" height="8" fill="url(#church-curb)" />
    </svg>
  )
}
