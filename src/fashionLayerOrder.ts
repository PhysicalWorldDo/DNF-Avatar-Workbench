export type FashionLayerMatch = {
  tag: string;
  values: readonly number[];
  defaultOrder: number;
  maskNumber: number | null;
  familyPath: string;
};

const FASHION_LAYER_ORDER_TEXT = String.raw`
[belt_a] = 1700
[belt_b] = 1000, 1100
[belt_b1] = 1101
[belt_c] = 1700, 1950
[belt_c1] = 1953
[belt_d] = 850
[belt_d1] = 852
[belt_df] = 854
[belt_e] = 2804
[belt_ef] = 2805
[belt_f] = 1952
[belt_g] = 1951
[belt_h] = 851
[body_h] = 10
[bswdb] = 650
[bswdc] = 2600
[cap_a] = 300, 700, 2100, 2500
[cap_af] = 2145
[cap_b] = 300, 700, 2100
[cap_bf] = 760
[cap_c] = 2500
[cap_cf] = 2530
[cap_cg] = 2510
[cap_d] = 300, 700
[cap_df] = 340
[cap_dh] = 320
[cap_e] = 2808
[cap_f] = 2810
[cap_g] = 2125
[cap_h] = 750
[cap_k] = 88
[cap_kf] = 89, 90
[coat_a] = 1800, 1899
[coat_af] = 1860
[coat_b] = 648, 860, 900, 904
[coat_bf] = 935
[coat_c] = 2300
[coat_cf] = 2320
[coat_cg] = 2310
[coat_d] = 500, 510, 554, 860, 904
[coat_df] = 520
[coat_dh] = 515
[coat_f] = 2850
[coat_g] = 1850, 1851, 2310
[coat_h] = 515, 925, 926
[coat_k] = 70
[coat_m] = 670, 672
[coat_mh] = 673
[coat_x] = 1960
[coat_xf] = 1964
[coat_xg] = 1961
[face_a] = 2700
[face_b] = 100, 260
[face_c] = 1925
[face_f] = 2830
[face_g] = 2750
[face_h] = 270
[face_x] = 1962
[gloveb] = 650
[glovec] = 2600
[hair_a] = 2000
[hair_af] = 2015
[hair_ag] = 2008
[hair_b] = 400, 800
[hair_bh] = 807
[hair_c] = 2400
[hair_d] = 400
[hair_df] = 450
[hair_dh] = 425
[hair_f] = 2820
[hair_f1] = 20
[katanab] = 650
[katanac] = 2600
[lswdb] = 650
[lswdc] = 2790
[neck_a] = 1900
[neck_b] = 1000
[neck_bf] = 1001
[neck_c] = 2200
[neck_cf] = 2201
[neck_d] = 545
[neck_df] = 601
[neck_e] = 2780, 2793, 2973
[neck_ef] = 2794
[neck_eg] = 2803
[neck_f] = 2840
[neck_g] = 2251
[neck_h] = 550
[neck_i] = 1830
[neck_if] = 1840
[neck_k] = 290, 291
[neck_kf] = 292
[neck_kh] = 291, 292
[neck_p] = 179
[neck_t] = 1810
[neck_x] = 1975, 2200
[neck_xf] = 1976
[neck_z] = 1963
[pants_a] = 1500
[pants_b] = 1300
[pants_c] = 1650
[pants_d] = 1150
[pants_f] = 1651
[pants_g] = 1501
[pants_h] = 1151
[pinkghosthand] = 49
[revb] = 650
[revc] = 2790
[rodb] = 650
[rodc] = 2790
[rodd] = 200
[shoes_a] = 1400
[shoes_af] = 1465
[shoes_b] = 1200
[shoes_bf] = 1220
[shoes_c] = 1600
[shoes_d] = 1130
[shoes_f] = 1601, 1610
[shoes_g] = 1450
[shoes_h] = 825
[shoes_k] = 120
[shoes_kh] = 125
[spearc] = 2790
[speard] = 200
[totemc] = 2600
[totemd] = 200
[totemg] = -200
`;

function parseFashionLayerOrder(): Readonly<Record<string, readonly number[]>> {
  const entries = [...FASHION_LAYER_ORDER_TEXT.matchAll(
    /^\[([^\]]+)\] = ([^\r\n]+)$/gm,
  )].map((match) => [
    match[1],
    Object.freeze(match[2].split(",").map((value) => Number(value.trim()))),
  ] as const);
  return Object.freeze(Object.fromEntries(entries));
}

export const FASHION_LAYER_ORDER = parseFashionLayerOrder();

const COMPACT_LAYER_TAG_PARTS: Readonly<Record<string, readonly [string, string]>> =
  Object.freeze({
    bswdb: ["bswd", "b"],
    bswdc: ["bswd", "c"],
    gloveb: ["glove", "b"],
    glovec: ["glove", "c"],
    katanab: ["katana", "b"],
    katanac: ["katana", "c"],
    lswdb: ["lswd", "b"],
    lswdc: ["lswd", "c"],
    revb: ["rev", "b"],
    revc: ["rev", "c"],
    rodb: ["rod", "b"],
    rodc: ["rod", "c"],
    rodd: ["rod", "d"],
    spearc: ["spear", "c"],
    speard: ["spear", "d"],
    totemc: ["totem", "c"],
    totemd: ["totem", "d"],
    totemg: ["totem", "g"],
  });

const TAG_MATCHERS = Object.keys(FASHION_LAYER_ORDER)
  .map((tag) => {
    const underscore = tag.indexOf("_");
    const parts = COMPACT_LAYER_TAG_PARTS[tag];
    if (underscore >= 0) {
      return {
        tag,
        base: tag.slice(0, underscore),
        suffix: tag.slice(underscore + 1).replaceAll("_", ""),
        exact: false,
      };
    }
    if (parts) {
      return { tag, base: parts[0], suffix: parts[1], exact: false };
    }
    return { tag, base: tag, suffix: "", exact: true };
  })
  .sort((left, right) =>
    (right.base.length + right.suffix.length) - (left.base.length + left.suffix.length));

function escapeRegularExpression(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeImgPath(path: string): string {
  return path.trim().replaceAll("\\", "/").toLowerCase();
}

function layerTagFromStem(stem: string): string | null {
  for (const matcher of TAG_MATCHERS) {
    const base = escapeRegularExpression(matcher.base);
    const suffix = escapeRegularExpression(matcher.suffix);
    const pattern = matcher.exact
      ? new RegExp(`(?:^|_)${base}(?:\\d+)?$`)
      : new RegExp(`(?:^|_)${base}\\d+${suffix}$`);
    if (pattern.test(stem)) return matcher.tag;
  }
  return null;
}

export function resolveFashionLayer(path: string): FashionLayerMatch | null {
  const normalized = normalizeImgPath(path);
  if (!normalized.endsWith(".img")) return null;

  const maskMatch = /_mask(\d+)\.img$/.exec(normalized);
  const maskNumber = maskMatch ? Number(maskMatch[1]) : null;
  const familyPath = maskMatch
    ? normalized.replace(/_mask\d+\.img$/, ".img")
    : normalized;
  const stem = familyPath
    .slice(familyPath.lastIndexOf("/") + 1, -".img".length);
  const tag = layerTagFromStem(stem);
  if (!tag) return null;
  const values = FASHION_LAYER_ORDER[tag];
  if (!values?.length) return null;

  return {
    tag,
    values,
    defaultOrder: Math.min(...values),
    maskNumber,
    familyPath,
  };
}
