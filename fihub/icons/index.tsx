import * as Phosphor from "@phosphor-icons/react";
import * as React from "react";
import { glyph, variant, type IconProps } from "./glyph";

// Replaces the outline-icons package for the client build, see
// fihub/vite/overrides.ts. Each export keeps the outline-icons name and props
// and draws the closest Phosphor icon.

export { Icon } from "outline-icons";

export const AcademicCapIcon = glyph(Phosphor.GraduationCapIcon);
export const AlignCenterIcon = glyph(Phosphor.TextAlignCenterIcon);
export const AlignFullWidthIcon = glyph(Phosphor.ArrowsOutLineHorizontalIcon);
export const AlignImageCenterIcon = glyph(Phosphor.AlignCenterHorizontalIcon);
export const AlignImageLeftIcon = glyph(Phosphor.AlignLeftIcon);
export const AlignImageRightIcon = glyph(Phosphor.AlignRightIcon);
export const AlignLeftIcon = glyph(Phosphor.TextAlignLeftIcon);
export const AlignRightIcon = glyph(Phosphor.TextAlignRightIcon);
export const ArchiveIcon = glyph(Phosphor.ArchiveIcon);
export const ArrowIcon = glyph(Phosphor.ArrowRightIcon);
export const AttachmentIcon = glyph(Phosphor.PaperclipIcon);
export const BackIcon = glyph(Phosphor.ArrowLeftIcon);
export const BeakerIcon = glyph(Phosphor.FlaskIcon);
export const BicycleIcon = glyph(Phosphor.BicycleIcon);
export const BillingIcon = glyph(Phosphor.CreditCardIcon);
export const BlockQuoteIcon = glyph(Phosphor.QuotesIcon);
export const BoldIcon = glyph(Phosphor.TextBIcon);
export const BookmarkIcon = glyph(Phosphor.BookmarkSimpleIcon);
export const BookmarkedIcon = glyph(Phosphor.BookmarkSimpleIcon, "fill");
export const BrowserIcon = glyph(Phosphor.BrowserIcon);
export const BugIcon = glyph(Phosphor.BugIcon);
export const BuildingBlocksIcon = glyph(Phosphor.PuzzlePieceIcon);
export const BulletedListIcon = glyph(Phosphor.ListBulletsIcon);
export const CalendarIcon = glyph(Phosphor.CalendarBlankIcon);
export const CameraIcon = glyph(Phosphor.CameraIcon);
export const CarrotIcon = glyph(Phosphor.CarrotIcon);
export const CaretDownIcon = glyph(Phosphor.CaretDownIcon);
export const CaretUpIcon = glyph(Phosphor.CaretUpIcon);
export const CaseSensitiveIcon = glyph(Phosphor.TextAaIcon);
export const CheckmarkIcon = glyph(Phosphor.CheckIcon);
export const ClockIcon = glyph(Phosphor.ClockIcon);
export const CloseIcon = glyph(Phosphor.XIcon);
export const CloudIcon = glyph(Phosphor.CloudIcon);
export const CodeIcon = glyph(Phosphor.CodeIcon);
export const CoinsIcon = glyph(Phosphor.CoinsIcon);
export const CollapsedIcon = glyph(Phosphor.CaretRightIcon);
export const CollapseIcon = glyph(Phosphor.ArrowsInLineVerticalIcon);
export const CommentIcon = glyph(Phosphor.ChatCircleIcon);
export const CopyIcon = glyph(Phosphor.CopyIcon);
export const CrossIcon = glyph(Phosphor.XIcon);
export const DatabaseIcon = glyph(Phosphor.DatabaseIcon);
export const DigitalIcon = glyph(Phosphor.CpuIcon);
export const DisconnectedIcon = glyph(Phosphor.WifiSlashIcon);
export const DisclosureIcon = glyph(Phosphor.CaretDownIcon);
export const DownloadIcon = glyph(Phosphor.DownloadSimpleIcon);
export const DraftsIcon = glyph(Phosphor.NotePencilIcon);
export const DuplicateIcon = glyph(Phosphor.CopySimpleIcon);
export const EditIcon = glyph(Phosphor.PencilSimpleIcon);
export const EmailIcon = glyph(Phosphor.EnvelopeIcon);
export const EmbedIcon = glyph(Phosphor.FrameCornersIcon);
export const ExpandedIcon = glyph(Phosphor.CaretDownIcon);
export const ExportIcon = glyph(Phosphor.ExportIcon);
export const EyeIcon = glyph(Phosphor.EyeIcon);
export const FeedbackIcon = glyph(Phosphor.ChatTeardropTextIcon);
export const FlameIcon = glyph(Phosphor.FlameIcon);
export const FolderIcon = glyph(Phosphor.FolderIcon);
export const GlobeIcon = glyph(Phosphor.GlobeIcon);
const Separator = glyph(Phosphor.CaretRightIcon);

/** Inline, so that it beats the faint fill that upstream gives separators. */
const separatorStyle = { fill: "var(--ui-muted-foreground)", opacity: 1 };

// Upstream draws GoToIcon only as the breadcrumb separator, in the divider
// color. shadcn's separator is a muted chevron.
export const GoToIcon = React.forwardRef<SVGSVGElement, IconProps>(
  (props, ref) => <Separator ref={ref} {...props} style={separatorStyle} />
);
export const GraphIcon = glyph(Phosphor.ChartBarIcon);
export const GroupIcon = glyph(Phosphor.UsersThreeIcon);
export const GrowIcon = glyph(Phosphor.PlantIcon);
export const HashtagIcon = glyph(Phosphor.HashIcon);
export const Heading1Icon = glyph(Phosphor.TextHOneIcon);
export const Heading2Icon = glyph(Phosphor.TextHTwoIcon);
export const Heading3Icon = glyph(Phosphor.TextHThreeIcon);
export const Heading4Icon = glyph(Phosphor.TextHFourIcon);
export const HiddenIcon = glyph(Phosphor.EyeSlashIcon);
export const HighlightIcon = glyph(Phosphor.HighlighterIcon);
export const HistoryIcon = glyph(Phosphor.ClockCounterClockwiseIcon);
export const HomeIcon = glyph(Phosphor.HouseIcon);
export const HorizontalRuleIcon = glyph(Phosphor.MinusIcon);
export const IceCreamIcon = glyph(Phosphor.IceCreamIcon);
export const ImageIcon = glyph(Phosphor.ImageIcon);
export const ImportIcon = glyph(Phosphor.ArrowSquareInIcon);
export const IndentIcon = glyph(Phosphor.TextIndentIcon);
export const InfoIcon = glyph(Phosphor.InfoIcon);
export const InputIcon = glyph(Phosphor.TextboxIcon);
export const InsertAboveIcon = glyph(Phosphor.RowsPlusTopIcon);
export const InsertBelowIcon = glyph(Phosphor.RowsPlusBottomIcon);
export const InsertLeftIcon = glyph(Phosphor.ColumnsPlusLeftIcon);
export const InsertRightIcon = glyph(Phosphor.ColumnsPlusRightIcon);
export const InternetIcon = glyph(Phosphor.GlobeSimpleIcon);
export const ItalicIcon = glyph(Phosphor.TextItalicIcon);
export const JournalIcon = glyph(Phosphor.NotebookIcon);
export const KeyboardIcon = glyph(Phosphor.KeyboardIcon);
export const KeyIcon = glyph(Phosphor.KeyIcon);
export const LeafIcon = glyph(Phosphor.LeafIcon);
export const LightBulbIcon = glyph(Phosphor.LightbulbIcon);
export const LightningIcon = glyph(Phosphor.LightningIcon);
export const LinkIcon = glyph(Phosphor.LinkSimpleIcon);
export const LibraryIcon = glyph(Phosphor.BooksIcon);
export const LogoutIcon = glyph(Phosphor.SignOutIcon);
export const MarkAsReadIcon = glyph(Phosphor.ChecksIcon);
export const MathIcon = glyph(Phosphor.MathOperationsIcon);
export const MenuIcon = glyph(Phosphor.ListIcon);
export const MoonIcon = glyph(Phosphor.MoonIcon);
export const MoreIcon = glyph(Phosphor.DotsThreeIcon);
export const MoveIcon = glyph(Phosphor.ArrowBendUpRightIcon);
export const NewDocumentIcon = glyph(Phosphor.FilePlusIcon);
export const NextIcon = glyph(Phosphor.ArrowRightIcon);
export const NotepadIcon = glyph(Phosphor.NotepadIcon);
export const OpenIcon = glyph(Phosphor.ArrowSquareOutIcon);
export const OrderedListIcon = glyph(Phosphor.ListNumbersIcon);
export const OutdentIcon = glyph(Phosphor.TextOutdentIcon);
export const PadlockIcon = glyph(Phosphor.LockSimpleIcon);
export const PageBreakIcon = glyph(Phosphor.RowsIcon);
export const PaletteIcon = glyph(Phosphor.PaletteIcon);
export const PDFIcon = glyph(Phosphor.FilePdfIcon);
export const PinIcon = glyph(Phosphor.PushPinIcon);
export const PlaneIcon = glyph(Phosphor.AirplaneIcon);
export const PlusIcon = glyph(Phosphor.PlusIcon);
export const PrintIcon = glyph(Phosphor.PrinterIcon);
export const PrivateCollectionIcon = glyph(Phosphor.FolderLockIcon);
export const ProfileIcon = glyph(Phosphor.UserCircleIcon);
export const PromoteIcon = glyph(Phosphor.ArrowCircleUpIcon);
export const PublishIcon = glyph(Phosphor.PaperPlaneTiltIcon);
export const QuestionMarkIcon = glyph(Phosphor.QuestionIcon);
export const RamenIcon = glyph(Phosphor.BowlFoodIcon);
export const ReactionIcon = glyph(Phosphor.SmileyIcon);
export const RegexIcon = glyph(Phosphor.AsteriskIcon);
export const ReplaceIcon = glyph(Phosphor.SwapIcon);
export const RestoreIcon = glyph(Phosphor.ArrowCounterClockwiseIcon);
export const ReturnIcon = glyph(Phosphor.ArrowElbowDownLeftIcon);
export const SearchIcon = glyph(Phosphor.MagnifyingGlassIcon);
export const ServerRackIcon = glyph(Phosphor.HardDrivesIcon);
export const SettingsIcon = glyph(Phosphor.GearSixIcon);
export const ShapesIcon = glyph(Phosphor.ShapesIcon);
export const ShieldIcon = glyph(Phosphor.ShieldIcon);
export const ShrinkIcon = glyph(Phosphor.ArrowsInIcon);
export const SparklesIcon = glyph(Phosphor.SparkleIcon);
export const SplitIcon = glyph(Phosphor.SquareSplitHorizontalIcon);
export const SportIcon = glyph(Phosphor.BasketballIcon);
export const ShuffleIcon = glyph(Phosphor.ShuffleIcon);
export const SidebarIcon = glyph(Phosphor.SidebarSimpleIcon);
export const SmileyIcon = glyph(Phosphor.SmileyIcon);
export const SortAlphabeticalIcon = glyph(Phosphor.SortAscendingIcon);
export const SortAlphabeticalReverseIcon = glyph(Phosphor.SortDescendingIcon);
export const SortAscendingIcon = glyph(Phosphor.ArrowUpIcon);
export const SortDescendingIcon = glyph(Phosphor.ArrowDownIcon);
export const SortManualIcon = glyph(Phosphor.ArrowsDownUpIcon);
export const StarredIcon = glyph(Phosphor.StarIcon, "fill");
export const StrikethroughIcon = glyph(Phosphor.TextStrikethroughIcon);
export const SunIcon = glyph(Phosphor.SunIcon);
export const SubscribeIcon = glyph(Phosphor.BellIcon);
export const SummaryIcon = glyph(Phosphor.ArticleIcon);
export const TableColumnsDistributeIcon = glyph(Phosphor.ColumnsIcon);
export const TableIcon = glyph(Phosphor.TableIcon);
export const TableMergeCellsIcon = glyph(Phosphor.ArrowsInLineHorizontalIcon);
export const TableSplitCellsIcon = glyph(Phosphor.ArrowsOutLineHorizontalIcon);
export const TableHeaderColumnIcon = glyph(Phosphor.SquareHalfIcon);
export const TableHeaderRowIcon = glyph(Phosphor.SquareHalfBottomIcon);
export const TableOfContentsIcon = glyph(Phosphor.ListDashesIcon);
export const TargetIcon = glyph(Phosphor.TargetIcon);
export const TeamIcon = glyph(Phosphor.UsersIcon);
export const TerminalIcon = glyph(Phosphor.TerminalWindowIcon);
export const TextWrapIcon = glyph(Phosphor.ParagraphIcon);
export const ThumbsUpIcon = glyph(Phosphor.ThumbsUpIcon);
export const ThumbsDownIcon = glyph(Phosphor.ThumbsDownIcon);
export const TodoListIcon = glyph(Phosphor.ListChecksIcon);
export const ToolsIcon = glyph(Phosphor.WrenchIcon);
export const TrashIcon = glyph(Phosphor.TrashIcon);
export const TruckIcon = glyph(Phosphor.TruckIcon);
export const UnpublishIcon = glyph(Phosphor.FileDashedIcon);
export const UnlinkIcon = glyph(Phosphor.LinkBreakIcon);
export const UnstarredIcon = glyph(Phosphor.StarIcon);
export const UserIcon = glyph(Phosphor.UserIcon);
export const UserAddIcon = glyph(Phosphor.UserPlusIcon);
export const UserRemoveIcon = glyph(Phosphor.UserMinusIcon);
export const UnsubscribeIcon = glyph(Phosphor.BellSlashIcon);
export const VehicleIcon = glyph(Phosphor.CarIcon);
export const WarningIcon = glyph(Phosphor.WarningIcon);
export const WebhooksIcon = glyph(Phosphor.WebhooksLogoIcon);
export const ZoomInIcon = glyph(Phosphor.MagnifyingGlassPlusIcon);
export const ZoomOutIcon = glyph(Phosphor.MagnifyingGlassMinusIcon);

export const CheckboxIcon = variant(({ checked }) =>
  checked ? [Phosphor.CheckSquareIcon, "fill"] : [Phosphor.SquareIcon]
);
export const CollectionIcon = variant(({ expanded }) =>
  expanded ? [Phosphor.FolderOpenIcon] : [Phosphor.FolderSimpleIcon]
);
export const DocumentIcon = glyph(Phosphor.FileTextIcon);
// A line icon in both states: upstream's filled default sits among line icons
// in menus and filters.
export const DoneIcon = glyph(Phosphor.CheckCircleIcon);
