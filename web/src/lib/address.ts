// An address is asked for in parts but kept as one text value, a part per line (owner, 2026-12-19):
//   88 Linden St
//   Apt 2
//   Boston, MA 02118
//   United States
export type Address = { street: string; apt: string; city: string; region: string; postal: string; country: string }

export const defaultCountry = 'United States'

// ISO 3166 codes and Kosovo; the browser names them, so no list of names ships with the app.
const codes =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD ' +
  'CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF ' +
  'GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN ' +
  'KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA ' +
  'NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI ' +
  'SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI ' +
  'VN VU WF WS XK YE YT ZA ZM ZW'

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

// United States first, the rest by name.
export const countries = [
  defaultCountry,
  ...codes
    .split(' ')
    .map((code) => regionNames.of(code) ?? code)
    .filter((name) => name !== defaultCountry)
    .sort((a, b) => a.localeCompare(b, 'en')),
]

export const emptyAddress: Address = { street: '', apt: '', city: '', region: '', postal: '', country: defaultCountry }

export function joinAddress(a: Address): string {
  const regionPostal = [a.region, a.postal].map((s) => s.trim()).filter(Boolean).join(' ')
  const locality = [a.city.trim(), regionPostal].filter(Boolean).join(', ')
  return [a.street, a.apt, locality, a.country]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n')
}

// Reads back what joinAddress wrote: three or four lines ending in a country it lists, split so that joining the
// parts gives the same text again. Anything else (typed before the parts, a country named differently, a line the
// parts can't hold) is null, and is edited as the text it is rather than guessed at.
export function splitAddress(value: string): Address | null {
  const lines = value.split('\n').map((s) => s.trim()).filter(Boolean)
  if (lines.length < 3 || lines.length > 4 || !countries.includes(lines.at(-1)!)) {
    return null
  }
  const country = lines.pop()!
  const locality = lines.at(-1)!
  // The last comma, since a city may hold one ("Washington, D.C."); a region rarely does.
  const comma = locality.lastIndexOf(', ')
  const city = comma < 0 ? locality : locality.slice(0, comma)
  const rest = comma < 0 ? [] : locality.slice(comma + 2).split(' ')
  // The postal code runs from the first word with a digit to the end: "02118", "H2X 1Y4", "1012 AB", "SW1A 1AA".
  const digit = rest.findIndex((word) => /\d/.test(word))
  const cut = digit < 0 ? rest.length : digit
  const parts: Address = {
    street: lines[0]!,
    apt: lines.length === 3 ? lines[1]! : '',
    city,
    region: rest.slice(0, cut).join(' '),
    postal: rest.slice(cut).join(' '),
    country,
  }
  return joinAddress(parts) === [...lines, country].join('\n') ? parts : null
}
