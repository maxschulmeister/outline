import styled from "styled-components";
import { s } from "@shared/styles";

const Separator = styled.div`
  flex-shrink: 0;
  align-self: center;
  height: 20px;
  width: 1px;
  background: ${s("divider")};
  margin: 0 4px;
`;

export default Separator;
