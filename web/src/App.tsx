import { Container, Stack, Text, Title } from '@mantine/core';

export function App() {
  return (
    <Container size="sm" py="xl">
      <Stack gap="xs">
        <Title order={1}>card-games</Title>
        <Text c="dimmed">Каркас web: React + Redux Toolkit + Mantine.</Text>
      </Stack>
    </Container>
  );
}
