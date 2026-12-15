type Props = {
  /** The size of the icon, 24px is default to match standard icons */
  size?: number;
};

/**
 * An icon of the letter "T", for plain text.
 *
 * @param props - the icon props.
 * @returns the icon element.
 */
export function TextIcon({ size = 24 }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d="M6 6C6 5.44772 6.44772 5 7 5H17C17.5523 5 18 5.44772 18 6C18 6.55228 17.5523 7 17 7H13V18C13 18.5523 12.5523 19 12 19C11.4477 19 11 18.5523 11 18V7H7C6.44772 7 6 6.55228 6 6Z" />
    </svg>
  );
}
