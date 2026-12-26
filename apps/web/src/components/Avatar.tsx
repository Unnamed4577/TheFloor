interface AvatarProps {
  name: string;
  src?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  ringClass?: string;
}

const sizeMap = {
  sm: "w-7 h-7 text-xs",
  md: "w-9 h-9 text-sm",
  lg: "w-12 h-12 text-base",
  xl: "w-16 h-16 text-xl",
};

export function Avatar({ name, src, size = "md", ringClass = "" }: AvatarProps) {
  const initials = (name || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={`${sizeMap[size]} rounded-full object-cover shrink-0 bg-slate-800 ${ringClass}`}
      />
    );
  }

  return (
    <div
      className={`${sizeMap[size]} rounded-full shrink-0 bg-gradient-to-br from-cyan-500/80 to-indigo-600/80 font-bold text-white flex items-center justify-center select-none ${ringClass}`}
    >
      {initials || "?"}
    </div>
  );
}
