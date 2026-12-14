import { format as formatDate } from "date-fns";
import * as React from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import Text from "@shared/components/Text";
import { dateLocale } from "@shared/utils/date";
import { RevisionHelper } from "@shared/utils/RevisionHelper";
import type Document from "~/models/Document";
import type Event from "~/models/Event";
import Revision from "~/models/Revision";
import { InputSelect, type Option } from "~/components/InputSelect";
import Switch from "~/components/Switch";
import useUserLocale from "~/hooks/useUserLocale";
import { revisionCollaboratorText } from "~/scenes/Document/components/History/utils";
import { ResizingHeightContainer } from "~/components/ResizingHeightContainer";
import { ConditionalFade } from "~/components/Fade";

// fihub: the switch and the comparison select sit on the panel without a
// frame, the select as a regular full-width select.

export const COMPARE_TO_PREVIOUS = "previous";

interface Props {
  showChanges: boolean;
  onShowChangesToggle: (checked: boolean) => void;
  items: (Revision | Event<Document>)[];
  document?: Document;
  selectedRevisionId?: string;
  compareTo: string;
  onCompareToChange: (value: string) => void;
}

export function HighlightChangesControl({
  showChanges,
  onShowChangesToggle,
  items,
  document,
  selectedRevisionId,
  compareTo,
  onCompareToChange,
}: Props) {
  const { t } = useTranslation();
  const userLocale = useUserLocale();
  const skipFadeRef = React.useRef(showChanges);

  const compareOptions = React.useMemo((): Option[] => {
    const revisionItems = items.filter(
      (item): item is Revision => item instanceof Revision
    );

    const locale = dateLocale(userLocale);
    const resolvedSelectedId =
      selectedRevisionId === "latest" && document
        ? RevisionHelper.latestId(document.id)
        : selectedRevisionId;

    const options: Option[] = [
      {
        type: "item",
        label: t("Previous version"),
        value: COMPARE_TO_PREVIOUS,
      },
    ];

    const latestId = document
      ? RevisionHelper.latestId(document.id)
      : undefined;

    const currentYear = new Date().getFullYear();
    let lastHeadingYear: number | undefined;

    for (const rev of revisionItems) {
      if (rev.id === resolvedSelectedId) {
        continue;
      }

      const revDate = new Date(rev.createdAt);
      const revYear = revDate.getFullYear();

      if (revYear !== currentYear && revYear !== lastHeadingYear) {
        options.push({
          type: "heading",
          label: String(revYear),
        });
        lastHeadingYear = revYear;
      }

      const dateLabel = formatDate(revDate, "MMM do, h:mm a", {
        locale,
      });
      const collaboratorText = revisionCollaboratorText(rev, t);

      options.push({
        type: "item",
        label: rev.name ?? dateLabel,
        value: rev.id === latestId ? "latest" : rev.id,
        description: collaboratorText,
      });
    }

    return options;
  }, [items, selectedRevisionId, document, userLocale, t]);

  return (
    <Content>
      <ResizingHeightContainer>
        <Text as="div">
          <Switch
            label={t("Highlight changes")}
            checked={showChanges}
            onChange={onShowChangesToggle}
          />
        </Text>
        {showChanges && (
          <ConditionalFade animate={!skipFadeRef.current}>
            <StyledInputSelect
              options={compareOptions}
              value={compareTo}
              onChange={onCompareToChange}
              label={t("Compare to")}
              displayValue={(item) => (
                <>
                  <CompareToLabel type="secondary">
                    {t("Compare to")}
                  </CompareToLabel>{" "}
                  {item?.label}
                </>
              )}
              labelHidden
            />
          </ConditionalFade>
        )}
      </ResizingHeightContainer>
    </Content>
  );
}

const CompareToLabel = styled(Text)`
  white-space: nowrap;
`;

const StyledInputSelect = styled(InputSelect)`
  width: 100%;
  margin-top: 8px;
`;

const Content = styled.div`
  margin: 0 16px 8px;
  flex-shrink: 0;
`;
