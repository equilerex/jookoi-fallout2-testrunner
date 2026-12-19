export async function settleCombatBeforeStop(
  status: { screen?: string; manual?: boolean },
  fight: () => Promise<unknown>,
): Promise<void> {
  if (!String(status.screen ?? '').startsWith('combat')) return;
  if (status.manual) {
    throw new Error('combat is active in manual control; finish it first or pass --force yes to end the session');
  }
  await fight();
}
