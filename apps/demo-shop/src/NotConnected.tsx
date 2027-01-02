export type NotConnectedProps = {
  readonly problems: readonly string[];
};

export function NotConnected({ problems }: NotConnectedProps) {
  return (
    <main className="main">
      <h1>The demo shop is not connected to Flaglab</h1>
      <ul>
        {problems.map((problem) => (
          <li key={problem}>{problem}</li>
        ))}
      </ul>
      <p>
        Copy <code>.env.example</code> to <code>.env.local</code>, fill it in, then restart the dev
        server.
      </p>
    </main>
  );
}
