import type { SVGProps } from "react"
import { motion } from "framer-motion"

interface FolderIconProps extends SVGProps<SVGSVGElement> {
    size?: number
    playKey?: number
}

export function FolderIcon({
    size = 17,
    playKey = 0,
    className,
    ...props
}: FolderIconProps) {
    return (
        <svg
            width={size}
            height={size}
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            className={className}
            aria-hidden="true"
            {...props}
        >
            <g
                key={playKey}
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
            >
                <motion.path
                    d="M12 7h8c0.55 0 1 0.45 1 1v10c0 0.55 -0.45 1 -1 1h-16c-0.55 0 -1 -0.45 -1 -1v-11Z"
                    strokeDasharray={62}
                    initial={{ strokeDashoffset: 62 }}
                    animate={{ strokeDashoffset: 0 }}
                    transition={{ duration: 0.6, ease: "easeOut" }}
                />
                <motion.path
                    d="M12 7h-9v-1c0 -0.55 0.45 -1 1 -1h6Z"
                    style={{ transformOrigin: "7.5px 7px", transformBox: "view-box" }}
                    initial={{ opacity: 0, scaleY: 0 }}
                    animate={{ opacity: 1, scaleY: 1 }}
                    transition={{
                        opacity: { delay: 0.6, duration: 0.01 },
                        scaleY: { delay: 0.6, duration: 0.2, ease: "easeOut" },
                    }}
                />
            </g>
        </svg>
    )
}