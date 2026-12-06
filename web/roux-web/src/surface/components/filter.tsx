// FilterChips: one filter as a row of chips, its chosen value written to the data model; no Form is involved.
import type { ReactComponentImplementation } from "@a2ui/react";
import { Flex, Text } from "@chakra-ui/react";
import { rouxCatalog } from "../../a2ui";
import { FilterChips as RouxFilterChips } from "../../table";
import { defineComponent, useComponentId } from "./component";

const { FilterChips: FilterChipsApi } = rouxCatalog.apis;

type Choices = readonly { value: string; label: string }[];

/**
 * Its label shows above the chips as a field's does, and the chips centre in the height of an input, so a Row lines it
 * up with the fields beside it.
 */
const FilterChips = defineComponent(FilterChipsApi, ({ props }) => (
  <Flex data-component-id={useComponentId()} direction="column" gap="1.5">
    <Text as="span" aria-hidden fontWeight="medium" fontSize="sm">
      {props.label}
    </Text>
    <Flex minH="10" align="center">
      <RouxFilterChips
        label={props.label as string}
        options={props.options as Choices}
        value={props.value as string | undefined}
        onChange={props.setValue}
      />
    </Flex>
  </Flex>
));

export const filterComponents: ReactComponentImplementation[] = [FilterChips];
