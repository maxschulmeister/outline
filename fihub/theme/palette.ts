// Color scales exported from anilume (brand #007cab, neutral chroma 0.012):
// https://anilume.maxschulmeister.dev/?c=v1.jVPRboMwDPyVKXuNJgKjLfzKtAeXpJA1JCiErlLFv89OVwqVkHgimPM5dz5urAOjQlA9K2_s6MFKOlTOOM9K9p4k-wqObOTMqiF4MPS1GRQ9_GDwybwyEBTjDyYs3XmwqWq8a2EGPukrIi9giCL5SEQ6Ru4agr5E1iV533kFEluQscbCl8h5ln9T0y94q229oWeX8wJ7OAP5M_SBlcEPCl871-utY7Oci919sLYnt6ElzRKeYgtn6lqZQVJtsnsyCXXo0GjLyjQZI73UfdC2wmvSHgaLhwNfG7aROh_5_PskfB0yrWQd8ljAQsICEZ16UfiyBQqJs0FdQ0ygBH-OuStEJg4xQhiu2nn9n1CozrVHV2JMp-3wFG1ugYaIyNh2ziqy7gnKOO3iDsoQdHReKgz5E7HjhwmxR0TvjF7MKbhIJkTBmdGtpnuj-VBjkVRhsW7CGylC6S0hP3M8OKnw52HQVcCiDRExFyG4mMkQK_QdIPpB_JFTZsY_
//
// Steps follow the anilume categories: 1–2 backgrounds, 3–5 component
// fills, 6–8 borders, 9–10 solid fills and 11–12 text.

/** One 12-step color scale, indexed from 1. */
export type Scale = Record<
  1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12,
  string
>;

export interface Palette {
  neutral: Scale;
  brand: Scale;
  negative: Scale;
  warning: Scale;
  positive: Scale;
  info: Scale;
}

const scale = (...steps: string[]): Scale => ({
  1: steps[0],
  2: steps[1],
  3: steps[2],
  4: steps[3],
  5: steps[4],
  6: steps[5],
  7: steps[6],
  8: steps[7],
  9: steps[8],
  10: steps[9],
  11: steps[10],
  12: steps[11],
});

/** Colors for the light appearance. */
export const light: Palette = {
  neutral: scale(
    "#fbfcfd",
    "#f8f9fa",
    "#eef1f2",
    "#e6e9eb",
    "#dee2e4",
    "#d6dadd",
    "#cad0d3",
    "#b6bdc1",
    "#878f94",
    "#7d8489",
    "#5f6569",
    "#1c2023"
  ),
  brand: scale(
    "#fcfdfe",
    "#f5fafd",
    "#e8f4fa",
    "#d8edf8",
    "#c7e4f4",
    "#b3d8ed",
    "#99c7e1",
    "#72b1d2",
    "#007cab",
    "#0073a0",
    "#0074a1",
    "#12374b"
  ),
  negative: scale(
    "#fffcfc",
    "#fff8f7",
    "#feebe7",
    "#ffdcd2",
    "#ffcdc1",
    "#fdbdae",
    "#f5a997",
    "#ec8f79",
    "#e54e27",
    "#dd451d",
    "#d13507",
    "#5c271d"
  ),
  warning: scale(
    "#fefdfb",
    "#fcfce9",
    "#f9f9c2",
    "#f7f29c",
    "#f1e978",
    "#ebda72",
    "#e2c560",
    "#dba82b",
    "#e0ac00",
    "#d8a400",
    "#a56800",
    "#4e351e"
  ),
  positive: scale(
    "#fbfefa",
    "#f6fbf3",
    "#e8f8e1",
    "#daf2cf",
    "#caeabc",
    "#b8dea7",
    "#9fce8c",
    "#7cba64",
    "#7dc55c",
    "#75bb55",
    "#447e1a",
    "#283d1e"
  ),
  info: scale(
    "#fdfdfe",
    "#f7f9ff",
    "#edf2fe",
    "#dfeaff",
    "#d0dfff",
    "#bfd1ff",
    "#a9bef9",
    "#8aa5ef",
    "#3765dd",
    "#2b5ad4",
    "#345dc7",
    "#1d2e5c"
  ),
};

/** Colors for the dark appearance. */
export const dark: Palette = {
  neutral: scale(
    "#111213",
    "#181a1b",
    "#212324",
    "#282a2c",
    "#2e3234",
    "#373b3d",
    "#43484b",
    "#5b6266",
    "#878f94",
    "#959da1",
    "#afb4b8",
    "#edeeef"
  ),
  brand: scale(
    "#0e151a",
    "#121a21",
    "#112a39",
    "#0c374b",
    "#13425a",
    "#1f4f69",
    "#295f7c",
    "#317295",
    "#007cab",
    "#2b88b6",
    "#7ac1ea",
    "#cae6f6"
  ),
  negative: scale(
    "#181211",
    "#1f1513",
    "#391713",
    "#4f160f",
    "#5e1d14",
    "#6e2a1e",
    "#863b2b",
    "#ac4d37",
    "#e54e27",
    "#ec623d",
    "#ff936e",
    "#fbd3ca"
  ),
  warning: scale(
    "#15120c",
    "#1d190f",
    "#2f2207",
    "#3e2900",
    "#4b3300",
    "#594000",
    "#6d5114",
    "#8b671d",
    "#e0ac00",
    "#c6b600",
    "#fed000",
    "#fae9b2"
  ),
  positive: scale(
    "#10150f",
    "#141b13",
    "#1a2b17",
    "#1e3918",
    "#27461f",
    "#325528",
    "#3e6631",
    "#4b7b3a",
    "#7dc55c",
    "#7cc65f",
    "#8ad765",
    "#cdf1b9"
  ),
  info: scale(
    "#111320",
    "#141726",
    "#172549",
    "#1b2f62",
    "#233a74",
    "#2d4484",
    "#375098",
    "#3f5eb2",
    "#3765dd",
    "#4f74e4",
    "#9ab2ff",
    "#d5e1ff"
  ),
};

/** Distinct hues for categorical data such as avatars and charts. */
export const distinct = {
  orange: "#ff9300",
  lime: "#b5bb00",
  cyan: "#4ac3d6",
  green: "#26a675",
  violet: "#6958d1",
  purple: "#ab4aba",
  teal: "#60c5ae",
  pink: "#e5456d",
};
