type Props = {
  /** The size of the icon, 24px is default to match standard icons */
  size?: number;
};

/**
 * An icon of the letter "U" above a bar, for underlined text.
 *
 * @param props - the icon props.
 * @returns the icon element.
 */
export function UnderlineIcon({ size = 24 }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    >
      <path d="M8 5V10.5C8 12.7091 9.79086 14.5 12 14.5C14.2091 14.5 16 12.7091 16 10.5V5" />
      <path d="M7 19H17" />
    </svg>
  );
}
