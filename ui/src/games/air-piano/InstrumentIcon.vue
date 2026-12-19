<script setup lang="ts">
import type { InstrumentId } from './band'
defineProps<{ name: InstrumentId }>()
</script>
<template>
  <svg
    viewBox="0 0 48 48"
    fill="none"
    stroke="#293f56"
    stroke-width="2.5"
    stroke-linejoin="round"
    stroke-linecap="round"
    aria-hidden="true"
  >
    <g v-if="name === 'piano'" transform="rotate(-8 24 24)">
      <rect x="3" y="10" width="42" height="29" rx="5" fill="#68cabb" />
      <path d="M6 19h36v16H6Z" fill="#fff9eb" stroke-width="1.6" />
      <path d="M12 19v16m6-16v16m6-16v16m6-16v16m6-16v16" stroke-width="1.3" />
      <path d="M12 20v7m6-7v7m12-7v7m6-7v7" stroke-width="4" />
    </g>
    <g v-else-if="name === 'guitar'" transform="rotate(42 24 24)">
      <path d="M20 25h8V6h-8Z" fill="#bf8151" />
      <path d="M20 4h8v8h-8Z" fill="#fcbd4d" />
      <path d="M16 28C13 22 16 18 24 18S35 22 32 28Q45 42 24 44Q3 42 16 28Z" fill="#ff9a54" />
      <circle cx="24" cy="29" r="4" fill="#884634" />
      <path d="M20 37h8" />
    </g>
    <g v-else-if="name === 'drums'">
      <path d="M6 19v17Q24 46 42 36V19Z" fill="#f77767" />
      <path d="M7 23l6 14 6-11 6 14 6-14 5 11 5-14" stroke="#ffe699" stroke-width="2" />
      <ellipse cx="24" cy="19" rx="18" ry="6" fill="#fff8e4" />
      <path d="M8 5l12 13M41 4 29 18" stroke-width="3.5" />
    </g>
    <g v-else-if="name === 'guzheng'" transform="rotate(-25 24 24)">
      <rect x="3" y="12" width="42" height="24" rx="6" fill="#bb6951" />
      <path d="M7 15h34v17H7Z" fill="#fdb770" />
      <path d="M8 19h32M8 24h32M8 29h32" stroke="#fff6cb" stroke-width="1.6" />
      <path d="M19 17v4m5 1v4m5 1v4" />
    </g>
    <g v-else-if="name === 'erhu'" transform="rotate(18 24 24)">
      <path d="M22 35V5h-6m1 6h10m-10 5h10" stroke-width="3.5" />
      <path d="M13 34l6-5h12l4 9-5 5H17Z" fill="#b06042" />
      <path d="M13 34l6-5 7 3 2 7-5 4h-6Z" fill="#ffcd72" />
      <path d="M7 29 40 19l-2 5-30 7" fill="#f6ba67" stroke-width="2" />
    </g>
    <g v-else-if="name === 'violin'" transform="rotate(30 24 24)">
      <path d="M20 24V4m-4 3h8m-8 4h8" stroke-width="4" />
      <path
        d="M14 28Q5 16 20 16Q35 16 26 28Q25 31 30 33Q35 43 20 44Q5 43 10 33Q15 31 14 28Z"
        fill="#f5a33f"
      />
      <path d="M20 14v22m-4 0h8m13-32v36" />
    </g>
    <g v-else transform="rotate(8 24 24)">
      <rect x="8" y="6" width="32" height="37" rx="7" fill="#eda561" />
      <circle cx="24" cy="33" r="5" fill="#985743" />
      <path d="M14 12v7m5-7v11m5-11v15m5-15v11m5-11v7" stroke="#fffbe0" stroke-width="3.5" />
      <path d="M11 15h26" />
    </g>
  </svg>
</template>
