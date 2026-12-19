<script setup lang="ts">
import { computed } from 'vue'
import type { Step } from './music'
const props = defineProps<{ step?: Step }>()
const energy = computed(() => props.step?.energy ?? 0)
const strum = computed(() => props.step?.notes.some((n) => n.instrument === 'guitar'))
const strike = computed(() => props.step?.notes.some((n) => n.instrument === 'drums'))
const press = computed(() =>
  props.step?.notes.some(
    (n) =>
      n.instrument !== 'drums' &&
      n.instrument !== 'guitar' &&
      n.instrument !== 'bass' &&
      n.instrument !== 'viola',
  ),
)
</script>
<template>
  <svg
    class="cloud-stage"
    viewBox="0 0 1000 330"
    fill="none"
    aria-hidden="true"
    stroke="#263e52"
    stroke-width="4.5"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <defs>
      <g id="blush" stroke="none">
        <ellipse rx="11" ry="6" fill="#ff9889" />
        <path d="m-5 1 2-3m4 4 2-3" stroke="#ffdad1" stroke-width="1.6" />
      </g>
      <g id="star">
        <path
          d="M0 -15Q2 -2 12 0Q2 2 0 15Q-2 2 -12 0Q-2 -2 0 -15Z"
          fill="#ffda53"
          stroke="#fff"
          stroke-width="3"
        />
      </g>
      <g id="eighth" stroke="none" fill="currentColor">
        <ellipse cx="-6" cy="1" rx="11" ry="8" transform="rotate(-22)" />
        <path d="M-1 4v-37h6q2 5 10 7t6 14Q16 -19 6 -19L5 4Z" />
      </g>
      <g id="eye" stroke="none">
        <ellipse rx="5.5" ry="8" fill="#263e52" />
        <circle cx="1" cy="-3.5" r="1.7" fill="white" />
      </g>
      <g id="stick">
        <path d="M0 0 11 -60" stroke-width="8" />
        <path d="M0 0 11 -60" stroke-width="3.5" stroke="#edb360" />
        <ellipse cx="11" cy="-60" rx="5.5" ry="7.5" fill="#ffcf85" stroke-width="3" />
      </g>
      <g id="tom">
        <rect x="-35" y="0" width="70" height="50" rx="9" fill="#f87262" />
        <path d="M-31 36H31V46H-31" fill="#da524c" stroke="none" />
        <path d="M-22 8v33M22 8v33" stroke="#fff3bf" stroke-width="5" />
        <rect x="-36" y="-3" width="72" height="11" rx="5" fill="#fff8dc" stroke-width="3" />
        <rect x="-36" y="41" width="72" height="10" rx="4" fill="#fff8dc" stroke-width="3" />
      </g>
    </defs>
    <!-- Cloud banks and a four-colour arc sit behind the band. -->
    <g stroke="none">
      <path
        d="M125 239Q97 169 172 161Q191 112 243 136Q284 93 313 155Q365 104 411 155L618 143Q633 89 686 122Q709 62 770 111Q835 92 849 155Q930 136 900 231Z"
        fill="#fff"
        opacity=".58"
      />
      <path
        v-for="(color, i) in ['#ff907a', '#ffd765', '#77d9b4', '#86adf8']"
        :key="color"
        :d="
          'M' +
          (255 + i * 20) +
          ' 254 a' +
          (245 - i * 20) +
          ' ' +
          (214 - i * 20) +
          ' 0 0 1 ' +
          (490 - i * 40) +
          ' 0'
        "
        :stroke="color"
        stroke-width="21"
        opacity=".86"
      />
      <path
        d="M99 252C69 203 143 179 163 213Q202 141 262 206Q290 173 334 188Q399 143 452 213L621 187Q684 132 731 200Q781 159 832 207Q880 182 903 225Q974 219 947 272Q931 303 852 296Q803 330 706 306Q659 340 562 308Q495 347 402 308Q316 339 254 309Q188 332 135 304Q36 311 54 273Q60 252 99 252Z"
        fill="#c5e7fa"
      />
      <path
        d="M99 246C69 197 143 173 163 207Q202 135 262 200Q290 167 334 182Q399 137 452 207L621 181Q684 126 731 194Q781 153 832 201Q880 176 903 219Q974 213 947 266Q931 297 852 290Q803 324 706 300Q659 334 562 302Q495 341 402 302Q316 333 254 303Q188 326 135 298Q36 305 54 267Q60 246 99 246Z"
        fill="#fffef9"
      />
      <g fill="#deeff5">
        <ellipse cx="244" cy="278" rx="105" ry="14" />
        <ellipse cx="498" cy="286" rx="143" ry="16" />
        <ellipse cx="759" cy="275" rx="110" ry="14" />
      </g>
    </g>
    <g class="sky-music">
      <use href="#star" x="143" y="104" />
      <use href="#star" x="625" y="48" />
      <use href="#star" x="865" y="170" />
      <use href="#eighth" transform="translate(97 163) rotate(-17)" color="#ff7561" />
      <use href="#eighth" transform="translate(343 88) rotate(15) scale(.9)" color="#2885aa" />
      <use href="#eighth" transform="translate(889 101) rotate(19) scale(1.25)" color="#765aa7" />
      <path
        d="M124 194l-14 -4m30 24 -20 4m741 6 16 -13m-9 25 20 -2"
        stroke="#38a9ba"
        stroke-width="6"
      />
    </g>
    <!-- The cat's guitar -->
    <g :transform="'rotate(' + (strum ? -3 - energy * 4 : 0) + ' 244 272)'">
      <path d="M191 261C116 272 128 210 153 211Q166 213 158 232Q156 244 187 239" fill="#ffb351" />
      <path d="M199 274Q158 238 216 177L286 185Q329 255 286 272Z" fill="#ffb351" />
      <ellipse cx="208" cy="269" rx="21" ry="11" fill="#fff1ce" />
      <ellipse cx="278" cy="269" rx="21" ry="11" fill="#fff1ce" />
      <g transform="rotate(-7 245 143)">
        <path
          d="M173 126Q163 68 180 65L219 91Q244 84 272 92L309 67Q325 69 313 127C349 234 139 235 173 126Z"
          fill="#ffb354"
        />
        <path d="M185 103 182 80 204 95M285 97 304 82 302 107" fill="#fa866f" stroke-width="2.5" />
        <path d="M227 92l2 14m14-16v19m15-17 -2 14" stroke="#cf6d39" stroke-width="7" />
        <path
          d="M186 168Q202 138 242 150Q290 134 303 172Q289 196 244 196T186 168"
          fill="#fff1cf"
          stroke="none"
        />
        <use href="#eye" x="211" y="139" />
        <use href="#eye" x="275" y="139" />
        <path d="m238 149 5 4 5-4Zm5 5q-8 12 -16 2m16 -2q7 11 16 2" stroke-width="3.5" />
        <use href="#blush" x="192" y="158" />
        <use href="#blush" x="293" y="158" />
        <path d="M181 152l-20 -4m20 14 -17 3m143-14 18-7m-17 18 17 2" stroke-width="3" />
      </g>
      <g transform="translate(227 229) rotate(-24)">
        <path
          d="M-10 -32Q8 -21 21 -30C47 -42 58 -19 49 0C58 28 43 37 23 31Q4 23 -11 34C-69 56 -73 -51 -10 -32Z"
          fill="#f46952"
        />
        <path d="M-28 -24Q-46 -21 -46 1" stroke="#ffb18c" stroke-width="5" />
        <circle r="15" fill="#593648" stroke="#ffd683" />
        <path d="M19 -9H118V9H19Z" fill="#a56341" />
        <rect x="110" y="-14" width="34" height="28" rx="7" fill="#ffcf6c" />
        <path d="M-27 -10V10" stroke-width="8" />
        <path d="M-28 -3H128M-28 3H128" stroke="#fff3c7" stroke-width="2" />
        <path d="M118 -16v-5m14 5v-5m-14 37v5m14-5v5" stroke-width="6" />
        <ellipse cx="72" cy="10" rx="12" ry="10" fill="#ffcb85" />
      </g>
      <ellipse
        cx="206"
        :cy="strum ? 210 : 222"
        rx="16"
        ry="12"
        transform="rotate(24 206 216)"
        fill="#ffd298"
      />
    </g>
    <!-- Headphones, bunny and drum kit -->
    <g>
      <g :transform="'translate(0 ' + (strike ? 3 + energy * 6 : 0) + ')'">
        <path d="M459 101C397 -3 463 -25 480 88M520 88C539 -26 604 -5 541 103" fill="#fffcf1" />
        <path
          d="M462 78Q432 9 455 34L474 79M527 79Q558 1 551 45L538 83"
          fill="#ffb4a8"
          stroke="none"
        />
        <path d="M411 153C388 39 605 31 589 153" stroke-width="17" />
        <path d="M411 153C388 39 605 31 589 153" stroke="#31baa8" stroke-width="9" />
        <path d="M418 143C422 51 581 49 582 145C600 235 398 235 418 143Z" fill="#fffcf1" />
        <rect x="398" y="125" width="29" height="53" rx="13" fill="#36c8b7" />
        <rect x="573" y="125" width="29" height="53" rx="13" fill="#36c8b7" />
        <path d="M410 137v26m180-26v26" stroke="#96f4d8" stroke-width="5" />
        <path d="M456 141q9 -14 18 0m52 0q9 -14 18 0" stroke-width="6" />
        <path
          d="M487 152Q501 156 513 152Q511 174 500 173Q489 173 487 152Z"
          fill="#ff857e"
          stroke-width="3.5"
        />
        <use href="#blush" x="452" y="159" />
        <use href="#blush" x="548" y="159" />
      </g>
      <path d="M412 269v-50m-22 56 22-15 21 15m155 -6v-50m-22 56 22-15 21 15" stroke-width="5" />
      <use href="#stick" :transform="'translate(445 207) rotate(' + (strike ? -75 : -50) + ')'" />
      <use href="#stick" :transform="'translate(555 207) rotate(' + (strike ? 32 : 58) + ')'" />
      <ellipse cx="445" cy="203" rx="18" ry="14" fill="#fffbf0" />
      <ellipse cx="555" cy="203" rx="18" ry="14" fill="#fffbf0" />
      <use href="#tom" transform="translate(419 212) rotate(8)" />
      <use href="#tom" transform="translate(581 212) rotate(-8)" />
      <circle cx="500" cy="238" :r="strike && step?.beat === 1 ? 60 : 56" fill="#ff795e" />
      <circle cx="500" cy="238" r="46" fill="#fff7de" stroke-width="3" />
      <path
        d="m500 210 9 18 19 2 -14 14 4 19 -18-9 -18 9 4-19 -14-14 19-2Z"
        fill="#ffca42"
        stroke-width="3"
      />
    </g>
    <!-- Little blue keyboard player -->
    <g :transform="'rotate(' + (press ? 4 : 0) + ' 752 264)'">
      <path
        d="M689 174C671 33 836 40 822 176L841 228Q831 259 798 246H706Q668 264 665 223Z"
        fill="#548ac4"
      />
      <path
        d="M697 157C697 111 732 114 754 137C778 110 814 114 814 159Q811 210 755 203Q691 209 697 157Z"
        fill="#fffdf0"
        stroke="none"
      />
      <path d="M701 98Q748 40 805 94L815 113Q755 93 693 124Z" fill="#f56c56" />
      <circle cx="746" cy="72" r="10" fill="#ffce62" />
      <path d="M769 104Q810 82 841 110Q833 130 777 118Z" fill="#ff925b" />
      <use href="#eye" x="727" y="151" />
      <use href="#eye" x="783" y="151" />
      <use href="#blush" x="710" y="171" />
      <use href="#blush" x="799" y="171" />
      <path d="M738 165Q755 151 772 165Q755 184 738 165Z" fill="#ffbc48" stroke-width="3.5" />
      <path d="M708 275 805 223M806 275 705 223" stroke-width="10" />
      <path d="M661 199H849L860 232Q860 241 848 242H662Q650 241 650 232Z" fill="#49c7b4" />
      <path d="M668 211H842L848 232H662Z" fill="#fffce9" stroke-width="3" />
      <path v-for="i in 13" :key="i" :d="'M' + (664 + i * 13) + ' 212v19'" stroke-width="2" />
      <path
        v-for="i in [1, 2, 4, 5, 6, 8, 9, 11, 12, 13]"
        :key="'b' + i"
        :d="'M' + (664 + i * 13) + ' 212v10'"
        stroke-width="7"
      />
      <ellipse
        cx="697"
        :cy="press ? 197 : 207"
        rx="23"
        ry="12"
        fill="#5389c3"
        transform="rotate(20 697 200)"
      />
      <ellipse
        cx="810"
        :cy="press ? 207 : 197"
        rx="23"
        ry="12"
        fill="#5389c3"
        transform="rotate(-20 810 200)"
      />
    </g>
  </svg>
</template>
