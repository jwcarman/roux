import { Flex, Heading, IconButton } from "@chakra-ui/react";
import { Link as RouterLink } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { LuArrowLeft } from "react-icons/lu";
import type { NavTo } from "./nav";

export interface PageHeaderProps {
  /** The page's title, its `h2` (the app's name is the shell's). */
  title: string;
  /** The page one level up, such as `{ to: "/items", label: "All items" }`: an arrow before the title links to it. */
  back?: { to: NavTo; label: string };
  /** The page's actions, such as "Invite user", at the title's far side. */
  children?: ReactNode;
}

/**
 * A page's title, with its actions beside it. It stands as tall as a button whether or not it has
 * one, so the title sits in the same place on every page, and its size is a surface's title's. A
 * page under another leads with a back arrow in the same row, so its title does not move down.
 */
export function PageHeader({ title, back, children }: Readonly<PageHeaderProps>) {
  return (
    <Flex justify="space-between" align="center" gap="3" wrap="wrap" minH="10">
      {back && (
        <IconButton asChild variant="ghost" size="sm" aria-label={back.label} ms="-2">
          <RouterLink to={back.to}>
            <LuArrowLeft />
          </RouterLink>
        </IconButton>
      )}
      <Heading as="h2" size="3xl" flex="1" minW="0">
        {title}
      </Heading>
      {children}
    </Flex>
  );
}
