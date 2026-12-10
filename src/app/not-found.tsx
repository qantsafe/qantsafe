import Link from "next/link";

export default function NotFound() {
  return (
    <div className="qs-wrap grid min-h-[50vh] place-content-center justify-items-center gap-4 py-20 text-center">
      <p className="qs-mono text-lime">404</p>
      <h1 className="qs-h2">Nothing at this address</h1>
      <p className="qs-body">The page does not exist. To check a wallet, paste it on the check page.</p>
      <Link href="/check" className="qs-btn">
        Check an address
      </Link>
    </div>
  );
}
