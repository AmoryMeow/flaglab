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
        Run <code>npm run seed -w @flaglab/demo-shop</code> to write <code>.env.local</code>, or
        copy <code>.env.example</code>, then restart the dev server.
      </p>
    </main>
  );
}
