// Hotel Catalog: the design library the range brief is written from. Client-safe and pure.
//
// Owner, 4 Dec 2026: every collection needs its own range, "not more than 20% of the design elements" carried from an
// earlier collection; seating varies a lot, the other pieces less. He shared trend pictures of study chairs, lounge
// chairs and sofas; each family below is OUR OWN description of one way such a piece is built, so a brief adapts a
// family to its bed and never copies anyone's product. The pictures are not in this repository (it is public).
//
// A family's code is written into the brief ("Study chair [C]: ..."), so the next collection can be told which
// families are taken. A collection without brief lines was made with the plain tuned words: DEFAULT_FAMILY.

export type Family = {
  code: string
  name: string
  /** How it is built, in plain words for the writer. */
  words: string
  /** Needs metal fabrication: possible, but say so. */
  metal?: true
  /**
   * Needs machines the factory does not have (bending press, CNC, moulded foam): owner, 5 Dec 2026. Kept here so the
   * code stays known, never offered to the writer.
   */
  hard?: true
}

export const SEATING = ['study_chair', 'lounge_chair', 'sofa', 'bench'] as const
export type SeatingKey = (typeof SEATING)[number]

/**
 * The tables and cabinets that name a family (owner, 5 Dec 2026: coffee tables and the TV unit, then every other piece).
 * They are not seats: they keep their parts (drawers, doors, storage) and are never upholstered.
 */
export const TABLE_FAMILY_PIECES = ['study_table', 'wardrobe', 'coffee_table', 'coffee_table_round', 'luggage_rack', 'pantry_unit', 'tv_unit'] as const

/** The built-in pieces of the Business hotel edition (owner, 5 Dec 2026). */
export const BUILT_IN_FAMILY_PIECES = ['bedside_wall', 'desk_tv_wall', 'entrance_wall'] as const

/** Pieces whose brief line names a family: every room piece (the seats, the bedside table, TABLE_FAMILY_PIECES and the built-in pieces). */
export const FAMILY_PIECES = [...SEATING, 'bedside', ...TABLE_FAMILY_PIECES, ...BUILT_IN_FAMILY_PIECES] as const
export type FamilyKey = (typeof FAMILY_PIECES)[number]

/** A bedside, study table or TV unit line that hangs it on the wall (owner, 4-5 Dec: allowed); the wall-hung families say it in these words. */
export const WALL_HUNG = /hangs on the wall|wall-hung/i

// The coffee table and the round one share one list (the words say which shape a family suits); each is taken on its own.
const COFFEE: readonly Family[] = [
  { code: 'T1', name: 'four legs and a lower shelf', words: 'four slim legs under a thin top with an open lower shelf near the floor: square legs at the corners of a rectangular top, round legs set in under a round one' },
  { code: 'T2', name: 'open frame under the top', words: 'the thin top rests on a slim open wooden frame, four slim legs joined just under the top by thin rails, the top overhanging a little with softly rounded edges' },
  { code: 'T3', name: 'three splayed legs', words: 'a round top on three splayed, tapered legs, each joined to the underside by a short flat arm that runs in from the edge' },
  { code: 'T4', name: 'tray top', words: 'a tray top: a raised solid-wood rim (routed from the top, or joined from flat segments) around a flat inset panel in wood or stone, on three or four slim tapered legs in wood or dark metal, sometimes joined low by a slim cross stretcher' },
  { code: 'T5', name: 'two panel legs', words: 'two flat solid panel legs set in from the ends of a rectangular or oval top, sometimes flared at the foot, with an optional open shelf between them near the floor' },
  { code: 'T6', name: 'corner block legs', words: 'four slim block legs at the corners rise flush with the surface of the top and hold its corners, joined under the top by a thin rail; rounded outer edges' },
  { code: 'T7', name: 'crossed trapezoid base', words: 'two open trapezoid wooden frames cross at right angles under a round top, each leaning out to the floor' },
  { code: 'T8', name: 'posts on a floor ring', words: 'four short flat posts stand on a round wooden ring at the floor and carry a round top, open between the posts' },
  { code: 'T9', name: 'drum pedestal', words: 'one round drum pedestal clad in vertical solid flutes or narrow staves (never bent), set well in under a thin round or oval top so the top floats over it' },
  { code: 'T10', name: 'curved segments', words: 'two or three curved wooden segments, like slices of a drum, stand at the edge of a round or oval top and carry it, with open gaps between them', hard: true },
  { code: 'T11', name: 'free-form top', words: 'a soft free-form top, like a pebble or a cloud, on three or four short round or fluted cylinder legs set in from its edge' },
]

export const LIBRARY: Record<FamilyKey, readonly Family[]> = {
  study_chair: [
    { code: 'A', name: 'floating back cushion', words: 'a separate soft back cushion carried on two slim posts or stems, with open air between it and the seat; seat pad on a light frame' },
    { code: 'B', name: 'Z-frame', words: 'each side is one angled wooden member rising from the back leg to hold a curved back pad, so the side reads as a Z; no front arm post' },
    { code: 'C', name: 'upholstered tub or shell', words: 'back and sides are one continuous upholstered shell that wraps the sitter, sometimes with an open gap or a second material on the outer back; it sits on a slim wooden seat rail with four tapered legs' },
    { code: 'D', name: 'sculpted wood frame', words: 'arms, legs and back rail flow into each other as one smooth, softly rounded wooden frame with no visible joints; box seat and back cushions inside it', hard: true },
    { code: 'E', name: 'framed back panel', words: 'a square wooden frame around a flat upholstered back panel, often with a hand-hold slot in the top rail; straight legs' },
    { code: 'F', name: 'wooden barrel back', words: 'a curved wooden top rail, cut from thick solid wood in short joined segments, wraps around a curved upholstered or woven cane back panel and runs down into low arms; tapered legs' },
    { code: 'G', name: 'metal frame with wood touches', words: 'a slim tubular or flat-bar metal frame with wooden arm caps or sleeves and upholstered seat and back pads', metal: true },
    { code: 'H', name: 'woven seat', words: 'a wooden frame whose seat is woven from leather straps or cord under a loose cushion, with a curved wooden back rail cut from thick solid wood' },
    { code: 'I', name: 'upholstered body in a wood under-frame', words: 'the seat, back and any arms are one tailored upholstered body that sits down into a slim wooden under-frame; the frame\'s seat rail shows as a thin line below the cushion and runs into softly shaped legs' },
    { code: 'J', name: 'shell with a back opening', words: 'an armless upholstered shell whose back has a cut-out opening above the seat, or a small wooden hand-grip set into the outer back; slim tapered legs, sometimes with a metal foot cap' },
    { code: 'K', name: 'high-back host chair', words: 'a tall, slightly flared upholstered back that sweeps down into low scooped arms, with a contrast fabric or piping on the outer back; square tapered legs' },
    { code: 'L', name: 'horn crest rail', words: 'a curved wooden top rail whose ends turn up like horns, carrying a padded upholstered band across the back; a thick round seat cushion on four straight legs' },
    { code: 'M', name: 'chunky block frame', words: 'thick square-section wooden members: the arms run straight back and turn into a back rail that holds an upholstered back roll, with doubled or H-shaped back legs' },
    { code: 'N', name: 'wrap-back on a ring rail', words: 'a thick upholstered back that wraps around the sitter and rests on a thin round wooden ring rail running into slim round legs; a separate soft round seat', hard: true },
    // Owner, 4 Dec 2026 (third set of study chair pictures): the one new idea in it.
    { code: 'O', name: 'arched A-frame sides', words: 'on each side the front and back legs lean in like an A and meet under the arm, leaving an arched opening below it; the arm rail sometimes carries a wrapped leather strap; an upholstered back and seat' },
  ],
  lounge_chair: [
    { code: 'L1', name: 'open wood frame, loose cushions', words: 'an exposed wooden frame with open sides and flat wooden armrests, loose seat and back cushions' },
    { code: 'L2', name: 'woven side panels', words: 'a wooden frame whose sides and arms are filled with woven cane or wrapped cord, loose cushions' },
    { code: 'L3', name: 'tub on a wood ring', words: 'a rounded, fully upholstered tub whose back and arms are one curve, sitting on a slim wooden ring base cut in segments from flat boards, with four tapered legs' },
    { code: 'L4', name: 'open-back tub', words: 'an upholstered tub with an open cut-out between the curved back and the seat, on a slim wooden base' },
    { code: 'L5', name: 'tub on a band', words: 'an upholstered tub sitting on a contrasting leather or upholstered base band, lifted on slim legs' },
    { code: 'L6', name: 'two-tone shell', words: 'an outer shell in leather or a darker shade wrapping an inner seat and back in a lighter or patterned fabric, on a slim sled or leg frame', metal: true },
    { code: 'L7', name: 'rolled back on wood posts', words: 'a thick rounded back roll that wraps around to the arms, held at each side by an exposed upright wooden post that runs to the floor' },
    { code: 'L8', name: 'swivel shell', words: 'a round, low, fully upholstered shell on a four-arm swivel star base', metal: true, hard: true },
    { code: 'L9', name: 'high-back slim lounge', words: 'a tall, slender, fully upholstered back with gently winged sides and slim arms, on splayed tapered legs' },
    { code: 'L10', name: 'metal-frame lounge', words: 'a boxy upholstered body on a slim metal frame, or a metal frame with wooden arm sleeves and loose cushions', metal: true },
  ],
  sofa: [
    { code: 'S1', name: 'box body on a wood base rail', words: 'a square upholstered body with straight arms sitting on an exposed wooden base rail with short tapered or square legs, loose cushions' },
    { code: 'S2', name: 'mid-century splayed', words: 'a boxy body with a single long seat cushion on a thin wooden rail and splayed, angled tapered legs' },
    { code: 'S3', name: 'tufted or channel back', words: 'a fixed tight back with vertical channels or deep buttoning that wraps into the arms, one long bench seat cushion, a slim wooden base' },
    { code: 'S4', name: 'sloped arms', words: 'arms that sweep down and out from the back in one curve, loose seat cushions, tapered legs' },
    { code: 'S5', name: 'cane side panels', words: 'a visible wooden frame with woven cane panels on the outer arms, soft loose cushions and round bolsters' },
    { code: 'S6', name: 'wooden post frame', words: 'soft seat, back and arm cushions held inside an open frame of slim wooden posts and rails' },
    { code: 'S7', name: 'low platform', words: 'soft rounded cushions resting on a thick wooden slab that stands on two or four solid block legs' },
    { code: 'S8', name: 'track arms on metal legs', words: 'straight square track arms and loose box cushions on slim metal legs', metal: true },
  ],
  // The owner shared no bench pictures: general bed-end bench types.
  bench: [
    { code: 'B1', name: 'wood frame with a seat pad', words: 'a wooden frame on four straight legs with a slim apron and a fixed upholstered seat pad on top' },
    { code: 'B2', name: 'upholstered block', words: 'a fully upholstered block with crisp edges, lifted on a recessed wooden or metal plinth' },
    { code: 'B3', name: 'channel or tufted top', words: 'a thick upholstered top with vertical channels or buttoning, on slim tapered legs' },
    { code: 'B4', name: 'sled base', words: 'an upholstered top carried on two wooden sled runners, one at each end' },
    { code: 'B5', name: 'bench with a lower shelf', words: 'an upholstered top over an open wooden or cane shelf near the floor' },
    { code: 'B6', name: 'waterfall ends', words: 'a wooden top that turns down at each end into solid side panels, with a loose seat cushion on top' },
    // Owner, 5 Dec 2026: bench references found on Pinterest overnight (our own words).
    { code: 'B7', name: 'cushion on a slab', words: 'a thick upholstered box cushion resting on a solid wooden slab top carried by two flat panel legs set in from the ends' },
    { code: 'B8', name: 'low wooden end arms', words: 'an open wooden frame with short wooden arms at both ends, a loose seat cushion and splayed tapered legs' },
    { code: 'B9', name: 'strap-wrapped cushion', words: 'a seat cushion held on a slim wooden frame by two leather straps wrapped around it, on tapered legs' },
    { code: 'B10', name: 'cane ends', words: 'a wooden frame whose two end frames hold woven cane panels, an upholstered top and an open lower shelf' },
    { code: 'B11', name: 'padded end bolsters', words: 'a long upholstered seat with short upholstered bolster arms at both ends, on a slim wooden base with straight legs' },
  ],
  // Owner, 4 Dec 2026: about 70 bedside pictures. One drawer over an open niche or shelf, or two drawers (his choice);
  // never upholstered; a stone top is allowed (only the bedside and the pantry get stone).
  bedside: [
    { code: 'N1', name: 'plain cube', words: 'a plain straight-sided cube standing on the floor, one flush drawer with a small recessed finger pull and an open niche below' },
    { code: 'N2', name: 'swept-side cabinet', words: 'the side panels sweep up in a soft curve at the back to carry a low raised back shelf or gallery above the top; a fluted or plain drawer, a stone top, slim tapered legs' },
    { code: 'N3', name: 'sled sides with a gallery lip', words: 'the two side panels run down to the floor as solid sled sides with rounded corners; a low raised lip on three sides of an inset stone top, a drawer with an inset ring pull and an open shelf below' },
    { code: 'N4', name: 'soft-radius case', words: 'every vertical corner softly rounded into a column, the sides running to the floor or onto short block feet; drawers with rounded edges and a long bar pull or grip slot, sometimes an open niche at the top' },
    { code: 'N5', name: 'rounded wrap frame, reeded fronts', words: 'a thick wooden frame with rounded corners wraps the top, sides and bottom like a picture frame around reeded (closely ribbed) drawer fronts with slim metal bar pulls, on a recessed plinth' },
    { code: 'N6', name: 'crescent side panel', words: 'one side panel is a tall half-moon curve that rises past the top and runs to the floor, holding a stone top and a stone-topped open shelf between drawers' },
    { code: 'N7', name: 'box on a round plinth', words: 'a soft-cornered box that seems to float on a small round recessed plinth in metal or dark wood, with drawers and a stone top' },
    { code: 'N8', name: 'round drum', words: 'a round drum-shaped body on a recessed base, its drawer front following the curve, reeded or plain, an open curved niche below and a stone or wood top, sometimes edged with a thin metal rim', hard: true },
    { code: 'N9', name: 'leather drum on outside legs', words: 'a round body wrapped (not padded) in stitched leather with a wood top, carried by four round wooden legs set outside the drum, and a small leather tab pull', hard: true },
    { code: 'N10', name: 'open metal frame, floating drawer', words: 'a slim metal frame with angled legs holds the top; the wooden drawer box hangs just under the top with open air around it', metal: true },
    { code: 'N11', name: 'mid-century splayed legs', words: 'a wooden case on short splayed, tapered legs joined by a gently arched rail; drawers with slim bar pulls set into a groove, or a drawer over an open niche' },
    { code: 'N12', name: 'posts carrying a tray top', words: 'four slim round wooden posts carry a tray-like top with a raised rim; the drawer box hangs between the posts below an open gap, with a round finger-hole pull' },
    { code: 'N13', name: 'table on posts with a lower shelf', words: 'a light table form: round or square wooden posts, sometimes rising a little above the top, a drawer hung just under the top and an open lower shelf on rails near the floor' },
    { code: 'N14', name: 'woven lower shelf', words: 'a light table form on slightly splayed legs with a drawer under the top and a lower shelf woven from paper cord, seagrass or cane' },
    { code: 'N15', name: 'woven drawer front', words: 'a wooden case on slim tapered legs whose drawer front is woven rope, rattan or cane set inside a wood frame, with small leather tab or brass knob pulls' },
    { code: 'N16', name: 'turned legs', words: 'a classic table with turned legs (baluster, bobbin or ring-turned) ending in turned or ball feet, a moulded top edge, a drawer with a knob and an open lower shelf' },
    { code: 'N17', name: 'sabre legs, reeded drawer', words: 'a reeded drawer under a deep moulded top that overhangs it, on four outswept sabre legs with an open lower shelf, and one small brass escutcheon pull' },
    { code: 'N18', name: 'traditional framed case', words: 'a framed case with raised or beaded moulded drawer panels, a shaped scalloped apron and short tapered legs; ring, bail or knob pulls; painted or stained' },
    { code: 'N19', name: 'bent-wood loop frame', words: 'the top and the two sides are one continuous bent wooden band with rounded corners, open above the drawer; the drawer is faced in fabric, leather or reeded wood, with a half-moon metal pull', hard: true },
    { code: 'N20', name: 'case on a separate base frame', words: 'a soft-cornered wooden case with a stone top resting on a separate low base frame of slim tapered legs in metal or wood; long bar pulls or grip slots' },
    { code: 'N21', name: 'lacquer or leather-faced case', words: 'a case in painted lacquer, or with drawer fronts faced in leather whose stitched straps are the pulls, a wood or stone top inside a raised rounded rim, on a recessed plinth or slim feet' },
    { code: 'N22', name: 'patterned veneer front', words: 'a plain case on slim tapered legs whose drawer front carries a pattern in veneer, a sunburst, chevron or inlaid lines, with one small metal pull' },
    { code: 'N23', name: 'wall-hung box', words: 'hangs on the wall with open floor under it: a straight wooden box with one drawer, or a drawer over an open niche, a recessed pull, sometimes a stone top with a low raised side lip or a soft light underneath' },
    { code: 'N24', name: 'wall-hung capsule', words: 'hangs on the wall with open floor under it: an oval capsule whose rounded ends are wrapped in stitched leather around a curved wooden drawer front with a small knob', hard: true },
  ],
  // Owner, 5 Dec 2026: 24 coffee table pictures. The family sets the base; the top stays thin, in wood or (owner,
  // 5 Dec: allowed now) stone, and a heavy base (block, drum, segments) must still read light.
  coffee_table: COFFEE,
  coffee_table_round: COFFEE,
  // Owner, 5 Dec 2026, overnight Pinterest search (our own words, pictures not kept): every piece takes a family, with
  // its parts kept (pieces.ts must). Desks: one drawer, a cable grommet, open knee space; wall-hung allowed.
  study_table: [
    { code: 'D1', name: 'four legs and an apron drawer', words: 'a flat top on four straight square legs at the corners, a slim apron with one flush drawer in the centre and open knee space' },
    { code: 'D2', name: 'splayed legs, hung drawer box', words: 'a thin top on slim splayed, tapered legs set in from the corners, with one shallow drawer box hung under the top' },
    { code: 'D3', name: 'gallery desk', words: 'a low raised lip (gallery) about 2 inches high along the back and both sides of the top, slim tapered legs and one drawer' },
    { code: 'D4', name: 'two panel ends', words: 'two solid side panels run from the top to the floor, a drawer under the top between them and a slim back rail for stiffness' },
    { code: 'D5', name: 'panel at one end, post at the other', words: 'one end stands on a solid side panel and the other on a single slim leg or simply turned round post, with a drawer under the top' },
    { code: 'D6', name: 'metal frame desk', words: 'a slim dark metal frame carrying a wood top, with one wooden drawer box hung under it', metal: true },
    { code: 'D7', name: 'wall-hung shelf desk', words: 'hangs on the wall with open floor under it: a thick floating top with one drawer cut into its front, carried on hidden brackets, sometimes with a fabric or wood panel on the wall above it' },
    { code: 'D8', name: 'low back stretcher', words: 'four slim legs joined only by one low back stretcher near the floor, a drawer under the top and softly rounded top corners' },
    { code: 'D9', name: 'sled ends', words: 'each end stands on a flat sled frame (an upright post into a floor runner), the two joined by a slim back rail' },
    { code: 'D10', name: 'fluted or cane drawer front', words: 'a light table on tapered legs whose drawer front is fluted solid wood or a cane panel in a wood frame, with a small leather tab pull' },
  ],
  // Wardrobes: two full-height doors that meet at the centre stay; the family sets the fronts, pulls and base.
  wardrobe: [
    { code: 'W1', name: 'flat doors on a plinth', words: 'two full-height flat veneer doors meeting at the centre with one shared recessed finger pull, on a slightly recessed plinth' },
    { code: 'W2', name: 'fluted band', words: 'flat doors with a band of vertical flutes across their middle third or lower half, and long slim vertical bar pulls' },
    { code: 'W3', name: 'fully fluted doors', words: 'both doors fully fluted with routed vertical grooves, with recessed finger pulls in their meeting edges' },
    { code: 'W4', name: 'cane panel doors', words: 'each door is a solid-wood frame holding a woven cane panel in its upper part, sometimes under a simple arched top cut in the frame, a plain panel below and slim bar pulls' },
    { code: 'W5', name: 'louvred doors', words: 'doors filled with horizontal solid-wood louvres in a frame, which also air the clothes, with small wooden pulls' },
    { code: 'W6', name: 'framed panel doors', words: 'each door has a flat raised frame around a recessed centre panel, with small round or short bar pulls' },
    { code: 'W7', name: 'grooved doors with ring pulls', words: 'flat doors each split by one routed vertical groove, with a large round metal ring pull on each' },
    { code: 'W8', name: 'carcass on legs', words: 'the carcass is lifted on short tapered legs or a separate low base frame instead of a plinth, with flush doors and edge pulls' },
    { code: 'W9', name: 'reeded fronts in a wrap frame', words: 'a thick wooden frame with softly rounded corners wraps the carcass, with reeded (closely ribbed) doors inside it and slim bar pulls' },
    { code: 'W10', name: 'two-tone fronts', words: 'doors in a painted or lighter finish inside a contrasting wood carcass frame, with slim wood or leather pulls' },
    { code: 'W11', name: 'pull band', words: 'a horizontal band of flutes or grooves at hand height across both doors serves as the pull, the rest of the doors plain' },
  ],
  // Luggage racks: a top for the suitcase, the owner's low back rail and the shoe shelf stay.
  luggage_rack: [
    { code: 'R1', name: 'slats on four legs', words: 'evenly spaced flat slats on four straight square legs, the low back rail on the back legs and a flat shoe shelf near the floor' },
    { code: 'R2', name: 'panel ends', words: 'two solid side panels carry the slatted top and a slatted shoe shelf, with the low back rail between them' },
    { code: 'R3', name: 'fixed X-frame with straps', words: 'two crossed (X) wooden side frames joined by rails, a top of wide flat leather or webbing straps, the low back rail and a slatted shoe shelf' },
    { code: 'R4', name: 'slats with wear strips', words: 'flat slats with thin brass or steel strips set into them so cases slide without marking, on straight tapered legs' },
    { code: 'R5', name: 'sled sides', words: 'each side is a sled frame of two posts on a floor runner, with slats across the top and the shoe shelf on the runners' },
    { code: 'R6', name: 'splayed legs', words: 'mid-century splayed, tapered legs, a slatted top and a slatted shoe shelf on rails' },
    { code: 'R7', name: 'metal frame, wood slats', words: 'a slim dark metal frame with wooden slats, a wooden back rail and a wooden shoe shelf', metal: true },
    { code: 'R8', name: 'turned legs', words: 'simply turned round legs, a slatted top and a slatted lower shelf, the back rail turned to match' },
  ],
  // Pantry units: the drawer over the fridge door, the stone top with its 3-inch wood upstand and the side vents stay.
  pantry_unit: [
    { code: 'P1', name: 'plain carcass on a plinth', words: 'a plain carcass on a slightly recessed closed plinth, a flush drawer over a flat fridge door' },
    { code: 'P2', name: 'carcass on legs', words: 'the carcass lifted on short tapered legs or a separate low base frame instead of a plinth' },
    { code: 'P3', name: 'fluted fronts', words: 'the drawer and door fronts fully fluted with routed vertical grooves' },
    { code: 'P4', name: 'cane door', words: 'the fridge door is a wood frame holding a woven cane panel lined behind, with a plain drawer above' },
    { code: 'P5', name: 'louvred door', words: 'the fridge door is filled with horizontal solid-wood louvres, which also help the fridge breathe' },
    { code: 'P6', name: 'framed fronts', words: 'a flat raised frame on the drawer and the door around recessed centre panels' },
    { code: 'P7', name: 'wrap frame', words: 'a thick wooden frame with softly rounded corners wraps the sides and plinth around the inset fronts' },
  ],
  // Owner, 5 Dec 2026: 16 TV unit pictures. The storage stays (a door at each end with the side-edge pull, one open
  // bay with a cable hole); the family sets the legs or base, the ends and the fronts. Wall-hung allowed, as the bedside.
  tv_unit: [
    { code: 'V1', name: 'low box on corner legs', words: 'a long low flat box on four short straight square legs at its corners, nothing joining the legs, flush doors at the ends and one open bay between them' },
    { code: 'V2', name: 'case on a base frame', words: 'the box rests on a separate low wooden base frame with slim tapered legs; the top and the base frame may be wood around a painted or lighter body' },
    { code: 'V3', name: 'mid-century splayed legs', words: 'the box stands on short splayed, tapered legs set in from its ends, with flush fronts and a softly rounded top edge' },
    { code: 'V4', name: 'rounded fluted ends', words: 'both ends of the box are half-rounds clad in vertical solid flutes glued over a simple former (the doors stay flat), the box lifted on slim round legs in wood or dark metal' },
    { code: 'V5', name: 'wall-hung flat box', words: 'hangs on the wall with open floor under it: a crisp flat box with flush fronts, sometimes a painted body under a wood top, with a soft light underneath' },
    { code: 'V6', name: 'wall-hung capsule', words: 'hangs on the wall with open floor under it: both ends rounded in plan, curved end doors and the open bay between them, with a soft light underneath', hard: true },
    { code: 'V7', name: 'wall-hung with a running shelf', words: 'hangs on the wall with open floor under it: a thin floating wood top runs on past one end of the box as an open shelf, the box below it holding the doors and the open bay' },
    { code: 'V8', name: 'wrap band', words: 'the top and both ends are one continuous band in a contrasting wood or paint (never stone) wrapping the inset wood door fronts, standing on a low base set well back' },
  ],
  // Owner, 5 Dec 2026: the Business hotel edition's built-in pieces, from his references of wall desks, open wardrobes,
  // entrance units and pantry niches (our own words; the pictures stay outside the repository). The family sets the
  // fronts, panels, edges, pulls, metal and lights; the parts in pieces.ts stay.
  bedside_wall: [
    { code: 'BW1', name: 'plain hung box', words: 'a crisp straight box with one drawer over an open niche, a recessed pull and a soft light under it' },
    { code: 'BW2', name: 'floating top over a drawer box', words: 'a thin floating top that runs a little past a slimmer drawer box hung under it, with the open niche below the drawer' },
    { code: 'BW3', name: 'wrap frame', words: 'a thicker frame with softly rounded front edges wraps the top, sides and bottom around an inset drawer front and the open niche' },
    { code: 'BW4', name: 'stone top with a back lip', words: 'a stone top with a low raised lip along the back and sides, over a drawer and an open niche' },
    { code: 'BW5', name: 'fluted drawer front', words: 'the drawer front fully fluted or reeded in solid wood, with one slim metal bar pull' },
    { code: 'BW6', name: 'two-tone box', words: 'a painted or lighter body under a wood top and a wood drawer front' },
    { code: 'BW7', name: 'on slim metal brackets', words: 'the wood box carried on two slim dark metal brackets fixed to the wall', metal: true },
  ],
  desk_tv_wall: [
    { code: 'DW1', name: 'counter on a back panel', words: 'one long wall-hung counter in front of a flat back panel, a desk drawer at the left, a hung two-drawer cabinet at the right and a light strip along the top of the panel' },
    { code: 'DW2', name: 'slatted panel behind the TV', words: 'the back panel in vertical solid-wood slats or flutes behind the TV part, plain behind the desk' },
    { code: 'DW3', name: 'framed TV bay', words: 'a slightly projecting wood frame on the back panel outlines the TV part, the panel inside it in a contrasting veneer or paint' },
    { code: 'DW4', name: 'lit shelf over the desk', words: 'one slim open shelf on the back panel above the desk, lit from below' },
    { code: 'DW5', name: 'thick floating counter', words: 'a thicker counter edge with a soft light hidden under its whole length, the back panel kept low' },
    { code: 'DW6', name: 'metal-edged counter', words: 'the counter edged and carried on a slim dark metal frame fixed to the wall, with a wood top', metal: true },
    { code: 'DW7', name: 'two-tone wall', words: 'the back panel in a lighter paint or a contrasting veneer, the counter and the cabinet in the main wood' },
  ],
  entrance_wall: [
    { code: 'EW1', name: 'three parts under a top box', words: 'flat flush fronts: the open hanging bay with the bench, the tall safe door and the pantry under one top box with three doors' },
    { code: 'EW2', name: 'dark metal hanging frame', words: 'the open bay framed in slim dark metal, the hanging rail dropped from the top box, the bench and the boxes in wood', metal: true },
    { code: 'EW3', name: 'contrast back panels', words: 'the open bay and the pantry niche lined with a contrasting back panel (a lighter veneer or a painted panel), the rest in the main wood' },
    { code: 'EW4', name: 'fluted doors', words: 'the tall safe door and the top box doors fluted or reeded in solid wood, the fridge door and drawer plain' },
    { code: 'EW5', name: 'mirror door', words: 'a full-height mirror set into the tall safe door inside a slim wood frame' },
    { code: 'EW6', name: 'lit bay and niche', words: 'a soft light strip under the top box lights the open bay and the bench, matched by the light in the pantry niche' },
    { code: 'EW7', name: 'outer wrap frame', words: 'a thicker outer frame with softly rounded front edges wraps the whole unit, the three parts set inside it' },
  ],
}

/**
 * A seat designed from scratch (owner, 4 Dec: the families are references, not a closed list). It never takes a
 * family, so it is always allowed; repeats of a new design are left to the 20% rule the writer is given.
 */
export const NEW_DESIGN = 'NEW'

/** What the plain tuned words (every collection before the brief, Trial 1 included) build. */
export const DEFAULT_FAMILY: Record<FamilyKey, string> = {
  study_chair: 'E', lounge_chair: 'L1', sofa: 'S1', bench: 'B1', bedside: 'N1', study_table: 'D1', wardrobe: 'W1',
  coffee_table: 'T1', coffee_table_round: 'T1', luggage_rack: 'R1', pantry_unit: 'P1', tv_unit: 'V1',
  bedside_wall: 'BW1', desk_tv_wall: 'DW1', entrance_wall: 'EW1',
}

/** The range the plain tuned words build, described by element, for the 20% comparison. */
export const DEFAULT_RANGE =
  'The plain range (made before range briefs): one wood taken from the bed, plain straight frames with square corners and slightly eased edges, straight square legs, flush drawers with a small recessed finger pull, no second material except a white marble top on the pantry unit, wardrobe and pantry on a recessed closed plinth, a study chair with a square wooden back frame around a flat upholstered panel and a hand-hold slot, a lounge chair and a sofa with exposed wooden frames, flat wooden arms or straight arms and loose piped cushions, a bench with a wooden frame and a seat pad.'

/** Which families another collection's brief took, piece by piece (its default where it has no line). */
export function familiesUsed(brief: string | null): Record<FamilyKey, string> {
  const used = { ...DEFAULT_FAMILY }
  for (const key of FAMILY_PIECES) {
    const code = briefCode(brief, key)
    if (code) used[key] = code
  }
  return used
}

/**
 * The families a new brief may use for a piece: the buildable ones no other collection took, or every buildable one
 * once all are taken. A hard family (owner, 5 Dec 2026: no advanced machines) is never offered.
 */
export function familiesFree(key: FamilyKey, others: readonly (string | null)[]): readonly Family[] {
  const taken = new Set(others.map(b => familiesUsed(b)[key]))
  const buildable = LIBRARY[key].filter(f => !f.hard)
  const free = buildable.filter(f => !taken.has(f.code))
  return free.length ? free : buildable
}

// Owner, 5 Dec 2026: "we do not have advanced machines, so cannot execute Chinese designs exactly in terms of
// upholstery, curving of wood". Every design (writer and picture) is held to these words.
export const CRAFT =
  'BUILT BY HAND AND WITH BASIC MACHINES: the factory has panel saws, a band saw, routers, a spindle moulder, a simple lathe and an upholstery shop, but no CNC, no bending press and no moulded foam. Use flat panels and solid sections; straight, tapered or simply turned legs; curves only where they can be cut from a flat board (a radius corner, an arch, a round, oval or free-form top, a rounded edge); flutes, grooves and reeding cut with a router or built from solid strips; cane or woven panels set in a frame; upholstery on flat or simply curved plywood with cut foam, plain, piped, channelled or simply buttoned. Never bent or curved doors and drawer fronts, steam-bent or bent-laminate frames, sculpted or carved flowing shapes, moulded shells or organic 3D forms. ' +
  // Owner, 26 Dec 2026: cane is expensive, so never where nobody sees it.
  'CANE ONLY WHERE A GUEST SEES IT: cane, rattan and woven cord cost a lot. On a table, desk or cabinet they go only on a drawer front, a door front or an open lower shelf. Never on the back panel of a niche, open bay or desk, never on the ends or sides, never inside. Where they do not fit, use plain wood.'

/** Owner, 4-5 Dec 2026: a designer product at a hotel budget ("a strong balance is required"). */
export const BUDGET =
  'BUDGET: a designer look at a hotel budget. At most one second material on a piece; veneered plywood for panels and solid wood for legs, rails and edges; standard hardware; as little wood as the design needs, never chunky or heavy.'

// ---- reading a brief ------------------------------------------------------------------------------------------
// A brief is plain lines: "LOOK: ...", then one line per piece ("Study chair [C]: ..."), then "SHARED: ...".
// Labels are the ones on the page (pieces.ts); a theme written before 4 Dec has no lines and stays a plain theme.

export const BRIEF_LABELS: Record<string, string> = {
  bedside: 'Bedside table', study_table: 'Study table', study_chair: 'Study chair', wardrobe: 'Wardrobe',
  lounge_chair: 'Lounge chair', coffee_table: 'Coffee table', coffee_table_round: 'Round coffee table', bench: 'Bench',
  luggage_rack: 'Luggage rack', pantry_unit: 'Pantry unit', tv_unit: 'TV unit', sofa: 'Sofa',
  bedside_wall: 'Wall-hung bedside', desk_tv_wall: 'Desk and TV wall', entrance_wall: 'Entrance wall',
}

/** The lines of a brief, by edition (owner, 5 Dec 2026): each edition has its own pieces (pieces.ts piecesFor). */
const RESORT_BRIEF_KEYS = ['bedside', 'study_table', 'study_chair', 'wardrobe', 'lounge_chair', 'coffee_table', 'coffee_table_round', 'bench', 'luggage_rack', 'pantry_unit', 'tv_unit', 'sofa'] as const
const BUSINESS_BRIEF_KEYS = ['bedside_wall', 'desk_tv_wall', 'entrance_wall', 'study_chair', 'lounge_chair', 'coffee_table_round'] as const
export const briefKeys = (edition: 'resort' | 'business'): readonly FamilyKey[] => edition === 'business' ? BUSINESS_BRIEF_KEYS : RESORT_BRIEF_KEYS

const lineOf = (brief: string | null, label: string) =>
  (brief ?? '').split(/\r?\n/).map(l => l.trim())
    .map(l => new RegExp(`^${label}\\s*(?:\\[(NEW|[A-Z]{1,2}\\d{0,2})\\])?\\s*:\\s*(.+)$`, 'i').exec(l))
    .find(Boolean) ?? null

/** The shared look; for a theme without lines, the whole theme. */
export function briefLook(brief: string | null): string | null {
  if (!brief?.trim()) return null
  return lineOf(brief, 'LOOK')?.[2].trim() ?? (isBrief(brief) ? null : brief.trim())
}

/**
 * Owner, 5 Dec 2026: the brief is in design words, so it ends with one plain sentence a sales person can say. It is
 * last, so the other collections' briefs shown to the writer (cut at 1,500 characters) keep their LOOK and lines.
 */
export const briefSummary = (brief: string | null): string | null => lineOf(brief, 'IN SHORT')?.[2].trim() ?? null

/**
 * Owner, 18 Dec 2026 (Fern, an all-wood bed: the bench came back taupe and the study chair cream): the brief names the
 * ONE upholstery fabric of the range. A new bed's runner and cushions are pictured in it. Since 24 Dec 2026 locking the
 * bed writes the fabric it really has into the line (fabricReader.ts), and every seat is pictured in those words.
 * A brief of before has no such line.
 */
export const briefFabric = (brief: string | null): string | null => lineOf(brief, 'FABRIC')?.[2].trim() ?? null

/** The AI's answer as one FABRIC line, or null when it is not one (a colour name needs a few words, not a paragraph). */
export function cleanFabric(text: string): string | null {
  const words = text.replace(/^\s*FABRIC\s*:/i, '').replace(/["`*]/g, '').replace(/\s+/g, ' ').trim()
  return words.length >= 8 && words.length <= 240 ? words.replace(/[.\s]*$/, '.') : null
}

/** The brief with this as its FABRIC line: the line it has is replaced, a brief without one gets it after the LOOK. */
export function withFabric(brief: string, fabric: string): string {
  const lines = brief.split(/\r?\n/)
  const at = lines.findIndex(l => /^\s*FABRIC\s*:/i.test(l))
  if (at >= 0) lines[at] = `FABRIC: ${fabric}`
  else lines.splice(lines.findIndex(l => /^\s*LOOK\s*:/i.test(l)) + 1, 0, `FABRIC: ${fabric}`)
  return lines.join('\n')
}

/** One piece's own design line, or null. */
export const briefLine = (brief: string | null, key: string): string | null =>
  BRIEF_LABELS[key] ? lineOf(brief, BRIEF_LABELS[key])?.[2].trim() ?? null : null

/** The family code a piece's line names, or null. */
export const briefCode = (brief: string | null, key: string): string | null =>
  BRIEF_LABELS[key] ? lineOf(brief, BRIEF_LABELS[key])?.[1]?.toUpperCase() ?? null : null

/** The brief cut into its lines, for reading on screen: nothing is left out. A line without a label joins the one above it. */
export function briefParts(brief: string | null): Array<{ label: string; code: string | null; text: string }> {
  const parts: Array<{ label: string; code: string | null; text: string }> = []
  for (const line of (brief ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const m = /^([A-Za-z][^:[\]]{0,39}?)\s*(?:\[([^\]]+)\])?\s*:\s*(.+)$/.exec(line)
    if (m) parts.push({ label: m[1], code: m[2] ?? null, text: m[3] })
    else if (parts.length) parts[parts.length - 1].text += ` ${line}`
    else parts.push({ label: '', code: null, text: line })
  }
  return parts
}

/** A brief has the LOOK line; anything else is a plain theme of before. */
export const isBrief = (brief: string | null) => !!brief && /^\s*LOOK\s*:/im.test(brief)

/**
 * What is wrong with a written brief, for the writer's answer. `allowed`: the families each family piece (the seats, the bedside, coffee tables, TV unit) may use.
 * Empty when it is usable.
 */
export function briefProblems(brief: string, allowed: Record<FamilyKey, readonly Family[]>, edition: 'resort' | 'business' = 'resort'): string[] {
  const problems: string[] = []
  if (!briefLook(brief)) problems.push('the LOOK line is missing')
  if (!briefFabric(brief)) problems.push('the FABRIC line is missing')
  for (const key of briefKeys(edition)) if (!briefLine(brief, key)) problems.push(`the ${BRIEF_LABELS[key]} line is missing`)
  for (const key of briefKeys(edition)) {
    const code = briefCode(brief, key)
    if (!code) problems.push(`the ${BRIEF_LABELS[key]} line names no family`)
    else if (code !== NEW_DESIGN && !allowed[key].some(f => f.code === code)) problems.push(`the ${BRIEF_LABELS[key]} repeats family ${code}`)
  }
  return problems
}

/**
 * Owner, 5 Dec 2026 (live test, leather grid bed): the bed's square grid came back on seven pieces and the room read
 * heavy and all the same. The range shares its wood, edge and pulls; the signature motif is for a few pieces only.
 */
export const COMMON_THREAD = 'COMMON THREAD, NOT A COPY: every piece shares the wood and its finish, the edge profile and the pull style, and that is what makes it one range. The bed\'s signature motif is used in full on at most three tables and cabinets (the ones a guest sees first, such as the bedside tables, the wardrobe or the TV unit); on the others it is one small trace (an edge, a pull or a leg) or nothing, so the room is never all the same. Built-in lights only when the bed has one, and then on at most two other pieces.'

/** Owner, 24 Dec 2026 (Saffron: a terracotta top that looked like leather): "majorly stone or wood. No fabric on bedside top". */
export const BEDSIDE_TOP =
  'The top of the bedside table is a hard, smooth surface: the stone its own design names, or otherwise the same wood as the bed. It is never fabric or leather and never padded or covered.'

/** Owner, 26 Dec 2026: "from the back, it should always be open", to save wood. The rail keeps the table from racking. */
export const BEDSIDE_BACK =
  'The open niche or shelf of a bedside table that stands on the floor has NO back panel: it is open at the back, so you look straight through it. Where the headboard runs on behind the bedside table, what you see through the shelf is the lower part of that same headboard, in its own fabric, cane or wood and in soft shadow, never a bright wall; where the headboard is only as wide as the bed, it is the plain wall. Only one slim wooden rail runs across the back, resting on the shelf. Its sides may be closed; the drawer keeps its own back.'

/** A grid, channel or tuft taken from the bed's upholstery is cut into wood; the TV unit came back with padded leather squares. */
export const MOTIF_IN_WOOD = 'A detail taken from the bed\'s upholstery (channels, tufting, buttons or a grid of squares) is cut into the wood or veneer as shallow grooves, never padded and never covered in leather or fabric.'

/**
 * The picture model draws what it reads: naming a grid in every piece's words put a grid on a pantry whose line said
 * plain (5 Dec 2026 retest). So the wood rule goes into a piece's picture words only when its own line takes such a detail.
 */
// A "button knob" or "button pull" is a pull, not the motif (test 2: it put the lattice on the pantry and the desk drawer).
const MOTIF_WORDS = /\b(grid|groove|channel|tuft|lattice)|\bbutton(?![\s-]+(knob|pull))/i
export const motifRule = (own: string): string => MOTIF_WORDS.test(own) ? MOTIF_IN_WOOD : ''

/**
 * Test 2 retest: with only the bedside, wardrobe and TV unit given the lattice, the pantry and the desk drawer still
 * took it from the LOOK and from the bedside in IMAGE 1. A piece whose line has no motif reads the look without its
 * motif sentences (the whole look if every sentence names it) and is told the motif is not on it; a piece that may not
 * have stone reads it without its stone sentences.
 */
// Owner rule: stone only on the bedside, the pantry and the coffee tables; the TV unit took the LOOK's "marble for tops" twice.
const STONE_WORDS = /\b(stone|marble|granite|travertine|terrazzo|quartz|onyx|slate)\b/i
export const STONE_TOPS: readonly string[] = ['pantry_unit', 'coffee_table', 'coffee_table_round', 'entrance_wall', 'bedside_wall']
export const lookFor = (look: string, own: string, stoneOk: boolean): string => {
  const plain = !MOTIF_WORDS.test(own)
  const kept = look.split(/(?<=\.)\s+/).filter(s => !(plain && MOTIF_WORDS.test(s)) && (stoneOk || !STONE_WORDS.test(s)))
  return kept.length ? kept.join(' ') : look
}
export const NOT_THE_MOTIF = 'Unless THIS PIECE\'S DESIGN names it, the bed\'s signature motif (such as the pattern on the bedside table\'s drawer in IMAGE 1) is not on this piece: its fronts, doors and panels are plain wood.'

/** A detail the look gives to other pieces stays off this one (the pantry took the bedside's and wardrobe's grid). */
export const OWN_DETAILS_ONLY = 'Its fronts, pulls and details are only the ones THIS PIECE\'S DESIGN names; a detail the COLLECTION LOOK gives to other pieces stays off this one.'
