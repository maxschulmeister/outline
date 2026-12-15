/**
 * The AI provider refused the turn because the account reached its usage
 * limit. The message is safe to show, it holds nothing of the provider's error.
 */
export class ProviderLimitError extends Error {
  /**
   * Creates the error.
   *
   * @param retryInMinutes when the limit resets, if the provider said so.
   */
  constructor(public retryInMinutes?: number) {
    super(
      `You have reached the usage limit of your AI provider. ${
        retryInMinutes !== undefined
          ? `Try again in about ${retryInMinutes} minutes`
          : "Try again later"
      }, or choose another model.`
    );
    this.name = "ProviderLimitError";
  }
}
