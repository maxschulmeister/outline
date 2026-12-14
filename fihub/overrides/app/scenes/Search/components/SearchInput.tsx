import { SearchIcon } from "outline-icons";
import * as React from "react";
import styled from "styled-components";
import { s } from "@shared/styles";
import Input, { NativeInput } from "~/components/Input";

// fihub: the shadcn input from the global restyle, one size up for the page's
// main field, instead of a filled field with its own focus color.

interface Props extends React.InputHTMLAttributes<HTMLInputElement> {
  name: string;
  defaultValue: string;
  ref: React.RefObject<HTMLInputElement | null>;
}

function SearchInput({ defaultValue, ref, ...rest }: Props) {
  React.useEffect(() => {
    // ensure that focus is placed at end of input
    const len = (defaultValue || "").length;
    ref.current?.setSelectionRange(len, len);
    const timeoutId = setTimeout(() => {
      ref.current?.focus();
    }, 100); // arbitrary number

    return () => {
      clearTimeout(timeoutId);
    };
  }, [ref, defaultValue]);

  return (
    <StyledInput
      {...rest}
      type="search"
      icon={<StyledSearchIcon />}
      defaultValue={defaultValue}
      ref={ref}
      spellCheck="false"
      margin="0 0 12px"
      autoFocus
    />
  );
}

const StyledInput = styled(Input)`
  ${NativeInput} {
    height: 40px;
    padding-inline-start: 8px;
    font-size: 16px;
  }
`;

const StyledSearchIcon = styled(SearchIcon)`
  margin-inline-start: 4px;
  color: ${s("textSecondary")};
`;

export default SearchInput;
