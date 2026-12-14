/** The part of a stylis element that the plugin reads and writes. */
interface Element {
  type: string;
  props: string | string[];
  value: string;
}

const border =
  /^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-width)?$/;

/**
 * A stylis plugin for styled-components that draws upstream's 1px borders and
 * 1px shadow rings as 0.5px hairlines. Browsers draw at least one device
 * pixel, so 1x screens keep 1px lines.
 *
 * @param element a stylis element; declarations are rewritten in place.
 */
export function hairlines(element: Element) {
  if (element.type !== "decl" || typeof element.props !== "string") {
    return;
  }

  if (border.test(element.props)) {
    element.value = element.value.replace(/(?<=[:\s])1px(?=[\s;])/g, "0.5px");
  } else if (element.props === "box-shadow") {
    element.value = element.value.replace(
      /(?<=(^|[:,\s])0 0 0 )1px(?=\s)/g,
      "0.5px"
    );
  }
}
