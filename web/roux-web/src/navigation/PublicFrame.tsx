import { Box, Button, Flex, HStack, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";

export interface PublicFrameProps {
  /** The business's name, shown beside its logo: the shell theme's (`useShellTheme().shown.appName`). */
  appName: string;
  /** The business's logo, the one the signed-in shell shows. */
  logo?: ReactNode;
  /** The page: a surface of what the link opens. */
  children: ReactNode;
}

/**
 * The frame of a page for someone outside the business, opened by an emailed link (a customer's
 * estimate or invoice), whether or not anyone is signed in: the business's logo and name across the
 * top with Print, and the page below, as wide as a document, on a tinted page from a small screen up.
 * Printing prints the page alone: no header, no buttons, no frame.
 */
export function PublicFrame({ appName, logo, children }: Readonly<PublicFrameProps>) {
  return (
    <Box minH="100dvh" bg={{ base: "bg", sm: "bg.subtle" }} css={{ "@media print": { background: "white" } }}>
      <Flex
        as="header"
        maxW="4xl"
        mx="auto"
        px="4"
        py="4"
        align="center"
        justify="space-between"
        gap="4"
        css={{ "@media print": { display: "none" } }}
      >
        <HStack gap="3">
          {logo}
          <Text fontWeight="semibold" fontSize="lg">
            {appName}
          </Text>
        </HStack>
        <Button variant="outline" size="sm" onClick={() => window.print()}>
          Print
        </Button>
      </Flex>
      <Box as="main" px={{ base: "0", sm: "4" }} pb={{ base: "0", sm: "8" }} css={{ "@media print": { padding: "0" } }}>
        <Box
          maxW="4xl"
          mx="auto"
          bg="bg"
          borderWidth={{ base: "0", sm: "1px" }}
          rounded={{ base: "none", sm: "l3" }}
          shadow={{ base: "none", sm: "sm" }}
          p={{ base: "4", sm: "8" }}
          css={{
            "@media print": { borderWidth: "0", boxShadow: "none", padding: "0", "& button": { display: "none" } },
          }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
}
