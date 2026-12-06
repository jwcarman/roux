// PageHeader: a page's title, its way back to its list and its actions, drawn by the same PageHeader a built-in page uses.
import type { ReactComponentImplementation } from "@a2ui/react";
import { rouxCatalog } from "../../a2ui";
import { PageHeader as RouxPageHeader } from "../../navigation";
import type { NavTo } from "../../navigation/nav";
import { buildChildren, defineComponent, useComponentId } from "./component";

const { PageHeader: PageHeaderApi } = rouxCatalog.apis;

const PageHeader = defineComponent(PageHeaderApi, ({ props, buildChild }) => (
  <div data-component-id={useComponentId()}>
    <RouxPageHeader
      title={props.title as string}
      {...(props.back ? { back: { to: props.back.to as NavTo, label: props.back.label } } : {})}
    >
      {props.actions && buildChildren(props.actions, buildChild)}
    </RouxPageHeader>
  </div>
));

export const pageHeaderComponents: ReactComponentImplementation[] = [PageHeader];
