import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Home } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-[1240px] px-4 py-10 md:px-8">
      <p className="font-mono text-sm text-muted-foreground">404</p>
      <h1 className="page-title mt-1">Page Not Found</h1>
      <p className="mt-2 text-[15px] text-muted-foreground">
        The page you're looking for doesn't exist or has been moved.
      </p>
      <Button asChild className="mt-5"><Link href="/" data-testid="link-home"><Home className="h-4 w-4" />Go to the overview</Link></Button>
    </div>
  );
}
