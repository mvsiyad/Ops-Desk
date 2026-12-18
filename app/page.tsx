import { getUsage, meta } from '../lib/dataset';
import Dashboard from './dashboard';

export default function Page() {
  return <Dashboard initial={getUsage({ service: '', from: meta.from, to: meta.to })} />;
}
