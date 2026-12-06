// A Dialog: a button that opens its children over the page, closed again by a command its children send.
import type { ReactComponentImplementation } from "@a2ui/react";
import { Button, CloseButton, Dialog, Portal, VStack } from "@chakra-ui/react";
import { FormExtraActionsContext, OverlayContentContext } from "@jwcarman/a2ui-chakra";
import { LuPlus } from "react-icons/lu";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { rouxCatalog } from "../../a2ui";
import { buildChildren, CloseDialogContext, defineComponent, useComponentId, useSurfaceModel } from "./component";

const { Dialog: DialogApi } = rouxCatalog.apis;

/** The surface's commands that succeeded, each told by the id of the component that sent it. */
export class CommandSuccesses {
  readonly #listeners = new Set<(sourceComponentId: string) => void>();

  /** Calls `listener` after each command that succeeds; returns the unsubscribe. */
  subscribe(listener: (sourceComponentId: string) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  succeeded(sourceComponentId: string): void {
    for (const listener of this.#listeners) listener(sourceComponentId);
  }
}

export const CommandSuccessesContext = createContext<CommandSuccesses | null>(null);

/** Told each time a Dialog opens, by its component id, before its children draw: the drafts it edits are copied then. */
export const DialogOpensContext = createContext<{ opened: (dialogId: string) => void } | null>(null);

const DialogC = defineComponent(DialogApi, ({ props, buildChild }) => {
  const id = useComponentId();
  const [open, setOpen] = useState(false);
  // The lists of a Select or MultiSelect inside open within the content, so a pick is not a click outside it.
  const content = useRef<HTMLDivElement>(null);
  // Made once, so the fields under it are not redrawn when it is.
  const [close] = useState(() => () => setOpen(false));
  const { componentsModel } = useSurfaceModel();
  const successes = useContext(CommandSuccessesContext);
  const opens = useContext(DialogOpensContext);
  // A command sent from inside it (its Form's submit) closes it once it succeeds; one from elsewhere leaves it be.
  useEffect(
    () =>
      successes?.subscribe((source) => {
        if (descendants(componentsModel, id).has(source)) setOpen(false);
      }),
    [successes, componentsModel, id],
  );
  return (
    <Dialog.Root
      size="lg"
      open={open}
      onOpenChange={(event) => {
        if (event.open) opens?.opened(id);
        setOpen(event.open);
      }}
      lazyMount
      unmountOnExit
    >
      <Dialog.Trigger asChild>
        <Button data-component-id={id} alignSelf="flex-start" variant={props.variant ?? "solid"}>
          {props.adds !== false && <LuPlus aria-hidden />}
          {props.label}
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content ref={content}>
            <OverlayContentContext.Provider value={content}>
              <Dialog.Header>
                <Dialog.Title>{props.title}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <CloseDialogContext.Provider value={close}>
                  {/* Cancel sits in its Form's action row, before the submit: the dialog has one footer. */}
                  <FormExtraActionsContext.Provider
                    value={
                      <Button variant="outline" onClick={close}>
                        Cancel
                      </Button>
                    }
                  >
                    <VStack align="stretch" gap="4">
                      {buildChildren(props.children, buildChild)}
                    </VStack>
                  </FormExtraActionsContext.Provider>
                </CloseDialogContext.Provider>
              </Dialog.Body>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" aria-label="Close" />
              </Dialog.CloseTrigger>
            </OverlayContentContext.Provider>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
});

/**
 * Every component under `id`, by the children the surface's components name. The components form a tree (a surface
 * whose children loop never draws), so the walk ends.
 */
function descendants(
  components: ReturnType<typeof useSurfaceModel>["componentsModel"],
  id: string,
  found = new Set<string>(),
): Set<string> {
  for (const child of components.getChildIds(id)) {
    found.add(child);
    descendants(components, child, found);
  }
  return found;
}

export const dialogComponents: ReactComponentImplementation[] = [DialogC];
