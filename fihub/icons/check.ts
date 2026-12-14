import type * as Upstream from "outline-icons";
import type { Matches } from "../overrides.types";
import type * as Icons from "./index";

/** Fails type checking when the replacement drops an outline-icons export. */
export type IconsCheck = Matches<typeof Icons, typeof Upstream>;
