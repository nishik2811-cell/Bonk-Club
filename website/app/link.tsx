import Next from "next/link";

// Every link except the menu's (go.tsx). Next asks the server about each link on screen, and again after every refresh, but gets nothing useful for pages like these:
// an open page sent a dozen requests at once every half minute, which started slow new copies of the site. So: only when clicked.
export default function Link(p: React.ComponentProps<typeof Next>) { return <Next prefetch={false} {...p} />; }
