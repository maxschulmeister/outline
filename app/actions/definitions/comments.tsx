import copy from "copy-to-clipboard";
import {
  CheckmarkIcon,
  CloseIcon,
  CopyIcon,
  DoneIcon,
  LinkIcon,
  SmileyIcon,
  TrashIcon,
} from "outline-icons";
import { toast } from "sonner";
import { CommentResolution } from "@shared/types";
import type Comment from "~/models/Comment";
import CommentDeleteDialog from "~/components/CommentDeleteDialog";
import ViewReactionsDialog from "~/components/Reactions/ViewReactionsDialog";
import { ProsemirrorHelper } from "~/models/helpers/ProsemirrorHelper";
import { createAction } from "..";
import { dialogActionFactory } from "./common";
import { ActiveDocumentSection } from "../sections";
import { commentPath, urlify } from "~/utils/routeHelpers";

export const deleteCommentActionFactory = ({
  comment,
  onDelete,
}: {
  comment: Comment;
  onDelete: () => void;
}) =>
  dialogActionFactory({
    analyticsName: "Delete comment",
    section: ActiveDocumentSection,
    name: (t) => `${t("Delete")}…`,
    title: (t) => t("Delete comment"),
    content: () => (
      <CommentDeleteDialog comment={comment} onSubmit={onDelete} />
    ),
    icon: <TrashIcon />,
    keywords: "trash",
    dangerous: true,
    stopEvent: true,
    visible: ({ stores }) => stores.policies.abilities(comment.id).delete,
  });

export const resolveCommentActionFactory = ({
  comment,
  onResolve,
}: {
  comment: Comment;
  onResolve: () => void;
}) =>
  createAction({
    name: ({ t }) => t("Mark as resolved"),
    analyticsName: "Resolve thread",
    section: ActiveDocumentSection,
    icon: <DoneIcon outline />,
    visible: ({ stores }) =>
      !comment.isSuggestion &&
      stores.policies.abilities(comment.id).resolve &&
      stores.policies.abilities(comment.documentId).update,
    perform: async ({ t }) => {
      await comment.resolve();
      onResolve();
      toast.success(t("Thread resolved"));
    },
  });

/**
 * Creates an action that accepts or rejects a suggestion: it changes the
 * document and resolves the thread of the suggestion.
 *
 * @param options.comment the thread of the suggestion.
 * @param options.accept whether to accept rather than reject it.
 * @param options.onResolve changes the document.
 * @returns the action.
 */
export const resolveSuggestionActionFactory = ({
  comment,
  accept,
  onResolve,
}: {
  comment: Comment;
  accept: boolean;
  onResolve: () => void;
}) =>
  createAction({
    name: ({ t }) => (accept ? t("Accept suggestion") : t("Reject suggestion")),
    analyticsName: accept ? "Accept suggestion" : "Reject suggestion",
    section: ActiveDocumentSection,
    icon: accept ? <CheckmarkIcon /> : <CloseIcon />,
    visible: ({ stores }) =>
      comment.isSuggestion &&
      stores.policies.abilities(comment.id).resolve &&
      stores.policies.abilities(comment.documentId).update,
    perform: async () => {
      onResolve();
      await comment.resolve(
        accept ? CommentResolution.Accepted : CommentResolution.Rejected
      );
    },
  });

export const unresolveCommentActionFactory = ({
  comment,
  onUnresolve,
}: {
  comment: Comment;
  onUnresolve: () => void;
}) =>
  createAction({
    name: ({ t }) => t("Mark as unresolved"),
    analyticsName: "Unresolve thread",
    section: ActiveDocumentSection,
    icon: <DoneIcon outline />,
    visible: ({ stores }) =>
      !comment.isSuggestion &&
      stores.policies.abilities(comment.id).unresolve &&
      stores.policies.abilities(comment.documentId).update,
    perform: async () => {
      await comment.unresolve();
      onUnresolve();
    },
  });

export const copyCommentActionFactory = ({
  comment,
  getSelectedText,
}: {
  comment: Comment;
  getSelectedText?: () => string;
}) =>
  createAction({
    name: ({ t }) => t("Copy"),
    analyticsName: "Copy comment",
    section: ActiveDocumentSection,
    icon: <CopyIcon />,
    keywords: "clipboard",
    perform: ({ t }) => {
      copy(getSelectedText?.() || ProsemirrorHelper.toPlainText(comment));
      toast.message(t("Copied to clipboard"));
    },
  });

export const copyCommentLinkActionFactory = ({
  comment,
}: {
  comment: Comment;
}) =>
  createAction({
    name: ({ t }) => t("Copy link"),
    analyticsName: "Copy comment link",
    section: ActiveDocumentSection,
    icon: <LinkIcon />,
    keywords: "clipboard",
    perform: ({ stores, t }) => {
      const document = stores.documents.get(comment.documentId);
      if (!document) {
        return;
      }

      copy(urlify(commentPath(document, comment)));
      toast.message(t("Link copied to clipboard"));
    },
  });

export const viewCommentReactionsActionFactory = ({
  comment,
}: {
  comment: Comment;
}) =>
  dialogActionFactory({
    analyticsName: "View comment reactions",
    section: ActiveDocumentSection,
    name: (t) => t("View reactions"),
    title: (t) => t("Reactions"),
    content: () => <ViewReactionsDialog model={comment} />,
    icon: <SmileyIcon />,
    stopEvent: true,
    visible: ({ stores }) =>
      stores.policies.abilities(comment.id).read &&
      comment.reactions.length > 0,
  });
