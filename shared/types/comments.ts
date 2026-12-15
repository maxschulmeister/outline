/** The kinds of comment threads. */
export enum CommentKind {
  /** A discussion of a passage. */
  Comment = "comment",
  /** A suggested change to a passage, which can be accepted or rejected. */
  Suggestion = "suggestion",
}

/** How the thread of a suggestion was resolved. */
export enum CommentResolution {
  /** The suggested change was made. */
  Accepted = "accepted",
  /** The suggested change was dropped. */
  Rejected = "rejected",
}
