import { LoaderCircle } from 'lucide-react';

export default function Loading() {
  return (
    <div role="status" className="notice">
      <LoaderCircle className="animate-spin text-blue-600" />
      진단서를 불러오고 있어요.
    </div>
  );
}
