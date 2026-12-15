import { observer } from "mobx-react";
import {
  ArrowIcon,
  CheckmarkIcon,
  CloseIcon,
  SparklesIcon,
} from "outline-icons";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { borderRadius, s } from "@shared/styles";
import Button from "~/components/Button";
import Spinner from "@shared/components/Spinner";
import type RewritePreview from "../extensions/RewritePreview";

interface Props {
  /** The rewrite preview that the card controls. */
  preview: RewritePreview;
}

/**
 * The card below a rewrite preview, to apply, discard, retry or refine it.
 *
 * @param props - the component props.
 * @returns the card, or nothing without a rewrite.
 */
export const RewriteCard = observer(function RewriteCard({ preview }: Props) {
  const { t } = useTranslation();
  const [refinement, setRefinement] = useState("");
  const { status, error } = preview;
  if (!status) {
    return null;
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (refinement.trim()) {
      preview.refine(refinement.trim());
      setRefinement("");
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      preview.discard();
    }
  };

  return (
    <Card
      role="group"
      aria-label={t("Rewrite")}
      aria-busy={status === "running"}
      onKeyDown={handleKeyDown}
    >
      {status === "done" && (
        <Refine onSubmit={handleSubmit}>
          <SparklesIcon size={20} />
          <RefineInput
            value={refinement}
            onChange={(event) => setRefinement(event.target.value)}
            placeholder={`${t("Tell the agent what else to change")}…`}
            aria-label={t("Tell the agent what else to change")}
            autoFocus
          />
          <Button
            type="submit"
            neutral
            icon={<ArrowIcon />}
            aria-label={t("Send")}
            disabled={!refinement.trim()}
          />
        </Refine>
      )}
      <Actions>
        {status === "running" ? (
          <Status>
            <Spinner />
            {t("Writing")}…
          </Status>
        ) : status === "error" ? (
          <Status role="alert">
            {error ?? t("Could not rewrite the text. Try again.")}
          </Status>
        ) : (
          <Button neutral borderOnHover onClick={preview.retry}>
            {t("Try again")}
          </Button>
        )}
        <Spacer />
        {status === "error" && (
          <Button neutral borderOnHover onClick={preview.retry}>
            {t("Try again")}
          </Button>
        )}
        <Button
          neutral
          borderOnHover
          icon={<CloseIcon />}
          onClick={preview.discard}
        >
          {t("Discard")}
        </Button>
        {status !== "error" && (
          <Button
            icon={<CheckmarkIcon />}
            onClick={preview.apply}
            disabled={status !== "done"}
          >
            {t("Apply")}
          </Button>
        )}
      </Actions>
    </Card>
  );
});

const Card = styled.div`
  margin: 8px 0 16px;
  padding: 6px;
  background: ${s("menuBackground")};
  box-shadow: ${s("menuShadow")};
  ${borderRadius(8)}
  font-size: 15px;
  line-height: normal;
  white-space: normal;
  user-select: none;
`;

const Refine = styled.form`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 0 6px 8px;
  margin-bottom: 6px;
  border-bottom: 1px solid ${s("divider")};
  color: ${s("textTertiary")};
`;

const RefineInput = styled.input`
  flex: 1;
  min-width: 0;
  height: 32px;
  border: 0;
  outline: none;
  background: none;
  font: inherit;
  color: ${s("text")};
  user-select: text;

  &::placeholder {
    color: ${s("placeholder")};
  }
`;

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

const Status = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px;
  color: ${s("textSecondary")};
`;

const Spacer = styled.div`
  flex: 1;
`;
