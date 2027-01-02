import { useId } from 'react';
import { DEMO_USERS, type DemoUser } from './users.js';

export type UserSwitcherProps = {
  readonly user: DemoUser;
  readonly onChange: (user: DemoUser) => void;
};

export function UserSwitcher({ user, onChange }: UserSwitcherProps) {
  const id = useId();
  return (
    <div className="user-switcher">
      <label htmlFor={id}>Signed in as</label>
      <select
        id={id}
        value={user.name}
        onChange={(event) => {
          const next = DEMO_USERS.find(({ name }) => name === event.target.value);
          if (next !== undefined) {
            onChange(next);
          }
        }}
      >
        {DEMO_USERS.map(({ name, context }) => (
          <option key={name} value={name}>
            {name} ({String(context['country'])}, {String(context['plan'])})
          </option>
        ))}
      </select>
    </div>
  );
}
