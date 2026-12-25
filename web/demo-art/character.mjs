// The demo character, drawn for this project as SVG. `character` gives one drawing of it; build.mjs turns the
// drawings the tools open with into PNGs. Replace public/demo/*.png to show other art.

const INK = '#2b2233';
const SKIN = '#ffe3d3';
const SKIN_SHADE = '#f4b9a8';
const HAIR = '#e0664f';
const HAIR_SHADE = '#b3423f';
const HAIR_LIGHT = '#f79a78';
const COAT = '#2f4a63';
const COAT_SHADE = '#1f3349';
const COAT_LIGHT = '#47698a';
const SHIRT = '#fff6e6';
const SHIRT_SHADE = '#e2d3c4';
const GOLD = '#f2b73f';
const GOLD_SHADE = '#c98524';
const EYE = '#2c8c84';
const EYE_DARK = '#154a52';
const LEATHER = '#8a4b36';
const LEATHER_SHADE = '#663226';

const line = (d, w = 5, extra = '') => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const shape = (d, fill, w = 5) => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
const flat = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
/** Mirrored about the middle of the face. */
const flip = (inner, cx = 400) => `<g transform="translate(${2 * cx} 0) scale(-1 1)">${inner}</g>`;

function eye(state) {
  // The viewer's right eye; the left one is its mirror image.
  if (state === 'closed') {
    return line('M433 404 Q462 428 497 398', 8) + line('M489 405 L501 411', 5) + line('M477 413 L485 422', 5) + line('M440 366 Q466 352 494 366', 4);
  }
  const open = 'M434 392 Q442 352 470 351 Q496 352 499 388 Q496 425 468 427 Q442 426 434 392 Z';
  const half = 'M434 398 Q466 384 499 393 Q495 425 468 427 Q442 426 434 398 Z';
  const lid = state === 'half' ? 'M430 400 Q466 382 505 391' : 'M429 394 Q440 348 471 346 Q499 347 506 385';
  return `
    <clipPath id="eye-${state}"><path d="${state === 'half' ? half : open}"/></clipPath>
    <g clip-path="url(#eye-${state})">
      <rect x="420" y="340" width="90" height="95" fill="#fffdf8"/>
      <ellipse cx="466" cy="391" rx="24" ry="33" fill="${EYE}"/>
      <path d="M440 340 H494 V${state === 'half' ? 408 : 384} Q466 ${state === 'half' ? 398 : 372} 440 ${state === 'half' ? 408 : 384} Z" fill="${EYE_DARK}"/>
      <ellipse cx="466" cy="392" rx="11" ry="16" fill="${EYE_DARK}"/>
      <ellipse cx="466" cy="415" rx="14" ry="7" fill="#7fd6c2"/>
      <path d="M425 340 H510 V${state === 'half' ? 397 : 366} Q466 ${state === 'half' ? 386 : 350} 425 ${state === 'half' ? 402 : 380} Z" fill="#5a4a66" opacity="0.28"/>
    </g>
    ${line(lid, 9)}
    ${line(state === 'half' ? 'M500 392 L511 389' : 'M503 378 L514 374', 6)}
    ${line('M448 428 Q468 434 488 424', 3.5)}
    ${line(state === 'half' ? 'M440 366 Q466 354 494 364' : 'M438 340 Q466 324 497 339', 4)}`;
}
const glint = (state, x) =>
  state === 'closed' ? '' : `<ellipse cx="${x}" cy="${state === 'half' ? 404 : 377}" rx="8" ry="${state === 'half' ? 5 : 10}" fill="#fff"/><circle cx="${x + 15}" cy="409" r="4" fill="#fff"/>`;

function mouth(state) {
  if (state === 'closed') return line('M382 467 Q400 478 420 465', 5) + line('M393 484 Q401 487 409 484', 3);
  if (state === 'half') {
    return `<path d="M382 464 Q400 471 420 463 Q416 484 401 485 Q386 484 382 464 Z" fill="#8c2f3d" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><path d="M390 479 Q401 471 412 478 Q408 483 401 483 Q394 483 390 479 Z" fill="#ef7f7f"/>`;
  }
  return `<path d="M377 459 Q400 468 425 458 Q424 499 401 501 Q379 499 377 459 Z" fill="#8c2f3d" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/><path d="M382 463 Q400 470 420 462 L418 470 Q400 477 384 471 Z" fill="#fff"/><path d="M386 491 Q401 478 416 490 Q410 499 401 499 Q392 499 386 491 Z" fill="#ef7f7f"/>`;
}

const backHair = `
  ${shape('M400 150 C268 146 210 250 214 372 C216 452 200 520 160 578 C184 580 204 574 220 562 C212 606 198 638 172 668 C204 670 230 658 250 640 C252 672 248 694 238 716 C290 700 330 660 350 600 L450 600 C470 660 510 700 562 716 C552 694 548 672 550 640 C570 658 596 670 628 668 C602 638 588 606 580 562 C596 574 616 580 640 578 C600 520 584 452 588 372 C592 250 534 146 400 150 Z', HAIR_SHADE)}
  ${flat('M232 380 C234 460 222 526 190 566 C206 564 220 556 232 544 C224 600 212 628 196 654 C222 648 240 634 256 612 C262 540 262 470 256 400 Z', HAIR)}
  ${flat('M568 380 C566 460 578 526 610 566 C594 564 580 556 568 544 C576 600 588 628 604 654 C578 648 560 634 544 612 C538 540 538 470 544 400 Z', HAIR)}
  ${line('M258 440 C262 520 258 590 246 636', 4)}${line('M542 440 C538 520 542 590 554 636', 4)}`;

const body = `
  <!-- legs -->
  ${shape('M322 1060 L330 1350 L392 1350 L398 1080 Z', '#3a3044')}
  ${shape('M404 1080 L412 1350 L474 1350 L480 1060 Z', '#3a3044')}
  ${flat('M334 1080 L340 1346 L352 1346 L350 1080 Z', '#574a66')}${flat('M418 1090 L424 1346 L436 1346 L434 1090 Z', '#574a66')}
  <!-- boots -->
  ${shape('M322 1296 Q360 1308 398 1296 L400 1402 Q402 1424 380 1424 L300 1424 Q286 1424 292 1406 Q300 1386 322 1378 Z', LEATHER)}
  ${shape('M406 1296 Q444 1308 482 1296 L484 1378 Q506 1386 514 1406 Q518 1424 504 1424 L424 1424 Q402 1424 404 1402 Z', LEATHER)}
  ${flat('M296 1408 L398 1408 Q398 1420 382 1421 L302 1421 Q292 1420 296 1408 Z', LEATHER_SHADE)}${flat('M406 1408 L510 1408 Q514 1420 502 1421 L424 1421 Q408 1420 406 1408 Z', LEATHER_SHADE)}
  ${line('M324 1330 Q360 1342 397 1330', 5)}${line('M407 1330 Q444 1342 481 1330', 5)}
  <!-- coat skirt, back then front -->
  ${shape('M300 840 C268 960 236 1070 214 1168 C300 1204 350 1190 400 1150 C450 1190 500 1204 588 1168 C566 1070 534 960 500 840 Z', COAT)}
  ${flat('M392 870 L400 1146 C360 1178 320 1192 270 1184 C320 1100 356 980 366 870 Z', COAT_SHADE)}
  ${flat('M500 850 C534 965 564 1070 584 1164 C560 1174 540 1180 520 1182 C520 1070 500 960 478 860 Z', COAT_SHADE)}
  ${flat('M306 850 C276 960 246 1070 226 1160 L246 1168 C266 1070 296 960 322 860 Z', COAT_LIGHT)}
  ${line('M400 850 L400 1150', 5)}${line('M330 900 C312 990 300 1070 292 1120', 4)}${line('M470 900 C488 990 500 1070 510 1120', 4)}
  ${line('M222 1140 C304 1172 352 1160 398 1122 C450 1160 500 1172 580 1140', 3, `stroke="${GOLD}" style="stroke:${GOLD}"`)}
  <!-- torso -->
  ${shape('M336 604 C300 616 276 632 268 664 C276 740 292 800 300 850 Q400 880 500 850 C508 800 524 740 532 664 C524 632 500 616 464 604 Z', COAT)}
  ${flat('M452 640 C470 720 480 790 484 850 L498 846 C506 800 520 740 528 668 C520 640 504 626 480 616 Z', COAT_SHADE)}
  ${flat('M284 660 C290 740 302 800 310 846 L326 850 C314 790 304 730 302 650 Z', COAT_LIGHT)}
  <!-- shirt and tie -->
  ${shape('M356 598 L400 770 L444 598 Z', SHIRT)}
  ${flat('M420 690 L444 600 L424 600 L404 740 Z', SHIRT_SHADE)}
  ${shape('M386 640 L414 640 L420 730 L400 762 L380 730 Z', HAIR)}
  ${flat('M404 644 L412 644 L417 728 L402 754 Z', HAIR_SHADE)}
  ${shape('M384 620 L416 620 L412 646 L388 646 Z', HAIR)}
  <!-- lapels -->
  ${shape('M352 592 L318 628 L340 682 L322 696 L398 800 L398 770 Z', COAT_LIGHT)}
  ${shape('M448 592 L482 628 L460 682 L478 696 L402 800 L402 770 Z', COAT)}
  ${line('M400 800 L400 852', 5)}
  <circle cx="380" cy="826" r="8" fill="${GOLD}" stroke="${INK}" stroke-width="4"/><circle cx="420" cy="826" r="8" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>
  <!-- belt and pouch -->
  ${shape('M300 846 Q400 878 500 846 L504 880 Q400 914 296 880 Z', LEATHER)}
  ${shape('M378 864 L424 864 L424 906 L378 906 Z', GOLD)}${shape('M388 875 L414 875 L414 895 L388 895 Z', LEATHER_SHADE, 4)}
  ${shape('M452 884 L520 872 L530 944 Q496 962 458 952 Z', LEATHER)}${shape('M450 882 L522 870 L524 902 Q490 920 454 910 Z', LEATHER_SHADE)}<circle cx="490" cy="908" r="6" fill="${GOLD}" stroke="${INK}" stroke-width="3"/>
  <!-- the viewer's left arm hangs down -->
  ${shape('M282 634 C246 646 232 690 224 752 C214 820 206 880 204 926 L262 936 C272 880 286 820 296 760 Z', COAT)}
  ${flat('M276 700 C270 780 262 860 254 930 L262 932 C272 880 286 820 294 762 Z', COAT_SHADE)}
  ${shape('M212 968 C204 1000 210 1030 224 1042 C240 1048 256 1036 260 1010 L262 966 Z', SKIN)}${line('M228 1010 L226 1038', 3.5)}${line('M242 1012 L242 1040', 3.5)}
  ${shape('M198 914 Q232 930 268 922 L268 972 Q232 982 200 968 Z', SHIRT)}${flat('M246 926 L264 924 L264 970 L246 974 Z', SHIRT_SHADE)}
  <!-- the other hand holds a lantern -->
  ${shape('M518 634 C556 650 572 700 580 760 C586 800 590 830 590 852 L532 872 C522 830 510 790 504 752 Z', COAT)}
  ${flat('M560 690 C572 740 582 800 586 848 L566 856 C562 800 552 740 540 690 Z', COAT_SHADE)}
  ${line('M596 922 Q600 900 616 900 Q634 902 636 926', 6)}
  ${shape('M538 896 C540 930 560 948 586 946 C606 944 616 930 612 908 L596 872 Z', SKIN)}${line('M570 924 Q580 934 592 928', 3.5)}${line('M588 912 Q598 922 608 916', 3.5)}
  ${shape('M524 850 Q560 860 594 838 L608 886 Q572 908 532 900 Z', SHIRT)}${flat('M576 850 L592 842 L604 884 L586 892 Z', SHIRT_SHADE)}
  ${shape('M586 928 L646 928 L654 948 L578 948 Z', GOLD)}
  ${shape('M584 948 L648 948 L656 1040 L576 1040 Z', '#ffe9a3')}
  ${flat('M616 962 C632 988 638 1002 634 1018 C630 1032 602 1032 598 1018 C594 1002 606 990 616 962 Z', '#ff9d45')}${flat('M616 990 C624 1004 626 1012 624 1020 C620 1028 612 1028 608 1020 C606 1012 610 1004 616 990 Z', '#fff3c4')}
  ${line('M600 948 L596 1040', 4)}${line('M632 948 L636 1040', 4)}
  ${shape('M570 1040 L662 1040 L658 1060 L574 1060 Z', GOLD)}${flat('M620 1044 L658 1044 L655 1057 L620 1057 Z', GOLD_SHADE)}
  <!-- capelet -->
  ${shape('M350 584 C296 596 246 626 226 690 C262 716 300 722 336 712 L372 640 Z', COAT_LIGHT)}
  ${shape('M450 584 C504 596 554 626 574 690 C538 716 500 722 464 712 L428 640 Z', COAT)}
  ${flat('M520 626 C544 644 560 666 568 688 C540 706 510 712 484 708 C508 690 520 660 520 626 Z', COAT_SHADE)}
  ${line('M236 680 C268 702 300 706 330 698', 3, `style="stroke:${GOLD}"`)}${line('M564 680 C532 702 500 706 470 698', 3, `style="stroke:${GOLD}"`)}
  <!-- neck and collar -->
  ${shape('M368 520 L366 590 Q400 632 434 590 L432 520 Z', SKIN)}
  ${flat('M369 534 Q400 566 431 534 L432 566 Q400 594 368 562 Z', SKIN_SHADE)}
  ${shape('M362 574 L340 604 L384 636 L400 618 Z', SHIRT)}${shape('M438 574 L460 604 L416 636 L400 618 Z', SHIRT)}`;

const face = `
  ${shape('M272 380 C246 366 238 400 250 426 C258 444 272 446 282 438 Z', SKIN)}${shape('M528 380 C554 366 562 400 550 426 C542 444 528 446 518 438 Z', SKIN)}
  ${line('M258 398 Q266 404 268 420', 3.5)}${line('M542 398 Q534 404 532 420', 3.5)}
  ${shape('M400 196 C300 196 266 280 270 376 C274 452 318 502 368 534 Q400 552 432 534 C482 502 526 452 530 376 C534 280 500 196 400 196 Z', SKIN)}
  ${flat('M274 330 C300 350 360 344 400 330 C440 344 500 350 526 330 L524 300 L276 300 Z', SKIN_SHADE)}
  <ellipse cx="318" cy="440" rx="25" ry="12" fill="#f58f86" opacity="0.55"/><ellipse cx="482" cy="440" rx="25" ry="12" fill="#f58f86" opacity="0.55"/>
  ${line('M398 434 Q404 440 399 445', 4)}
  ${line('M300 318 Q330 302 364 316', 5, `style="stroke:${HAIR_SHADE}"`)}${line('M436 316 Q470 302 500 318', 5, `style="stroke:${HAIR_SHADE}"`)}`;

const frontHair = `
  ${shape('M250 300 C232 380 232 450 254 520 C262 500 270 486 276 470 C282 420 280 380 292 336 Z', HAIR)}
  ${shape('M550 300 C568 380 568 450 546 520 C538 500 530 486 524 470 C518 420 520 380 508 336 Z', HAIR)}
  ${flat('M544 330 C556 390 556 440 544 494 C536 470 528 460 530 430 C528 390 526 360 520 340 Z', HAIR_SHADE)}
  ${shape('M400 176 C300 170 246 226 248 318 C252 344 262 356 274 366 C286 340 300 322 318 308 C318 336 324 354 336 372 C350 342 368 322 390 306 C390 326 396 344 408 360 C418 338 432 320 450 304 C456 330 468 350 486 368 C494 344 498 326 500 310 C514 326 522 344 528 364 C542 350 550 334 552 312 C552 226 498 170 400 176 Z', HAIR)}
  ${flat('M266 306 C272 282 284 266 300 254 L312 266 C296 278 284 294 278 318 Z', HAIR_LIGHT)}${flat('M346 268 C354 258 364 250 376 246 L372 268 C362 272 352 282 344 292 Z', HAIR_LIGHT)}${flat('M424 246 C440 252 452 262 462 276 L450 288 C442 276 432 270 420 268 Z', HAIR_LIGHT)}${flat('M504 258 C518 270 528 286 532 306 L520 306 C514 292 508 282 498 274 Z', HAIR_LIGHT)}
  ${line('M390 306 C392 282 398 262 408 248', 4)}${line('M318 308 C322 288 330 272 342 260', 4)}${line('M500 310 C496 288 488 272 478 260', 4)}`;

const hat = `
  ${shape('M236 236 C250 120 330 72 412 76 C500 80 560 130 566 236 C510 206 460 196 400 196 C340 196 290 208 236 236 Z', COAT)}
  ${flat('M470 92 C526 112 556 160 562 230 C540 218 520 210 498 206 C508 166 498 126 470 92 Z', COAT_SHADE)}
  ${flat('M268 206 C276 150 316 108 366 94 C326 122 304 156 298 198 Z', COAT_LIGHT)}
  ${shape('M224 246 C280 196 340 184 400 184 C462 184 522 196 578 246 C584 262 572 268 560 262 C510 226 456 216 400 216 C344 216 292 226 242 262 C230 268 218 262 224 246 Z', COAT_SHADE)}
  ${line('M240 246 C292 210 344 200 400 200 C456 200 510 210 562 246', 3.5, `style="stroke:${GOLD}"`)}
  <circle cx="468" cy="150" r="20" fill="${GOLD}" stroke="${INK}" stroke-width="5"/><path d="M468 137 L472 147 L482 148 L474 154 L477 164 L468 158 L459 164 L462 154 L454 148 L464 147 Z" fill="${SHIRT}"/>
  ${line('M404 76 Q402 62 412 54', 6)}`;

/** The head alone, without the hair behind it. */
const head = (eyes, m) => `${face}${eye(eyes)}${flip(eye(eyes).replaceAll(`eye-${eyes}`, `eye-${eyes}-l`))}${glint(eyes, 458)}${glint(eyes, 326)}${mouth(m)}${frontHair}${hat}`;

/** One drawing: eyes 'open' | 'half' | 'closed', mouth 'closed' | 'half' | 'open'. */
export const character = ({ eyes = 'open', mouth: m = 'closed' } = {}) => `${backHair}${body}${head(eyes, m)}`;

/** What sways, in white on black, as an artist would paint it: the hair beside the shoulders and the coat's skirt. */
export const swaying = `<rect x="-200" y="-200" width="1400" height="2000" fill="#000"/>
  <defs><clipPath id="locks"><path d="M150 400 L286 400 L270 500 L262 580 L262 760 L120 760 Z M650 400 L514 400 L530 500 L538 580 L538 760 L680 760 Z"/></clipPath>
  <clipPath id="skirt"><path d="M284 960 L516 960 L556 1062 L620 1070 L620 1220 L180 1220 L180 1070 L264 1056 Z"/></clipPath></defs>
  <g clip-path="url(#locks)"><g style="filter:brightness(0) invert(1)">${backHair}</g><g style="filter:brightness(0)">${body}</g><g style="filter:brightness(0) invert(1)">${frontHair}</g></g>
  <g clip-path="url(#skirt)">${shape('M300 840 C268 960 236 1070 214 1168 C300 1204 350 1190 400 1150 C450 1190 500 1204 588 1168 C566 1070 534 960 500 840 Z', '#fff').replaceAll(INK, '#fff')}</g>`;

/** A punch landing on a shield, on a transparent background, 1280 by 720. The blow lands at PUNCH_AT. */
export const PUNCH_AT = [0.655, 0.5];
const streaming = `
  ${shape('M330 180 C240 150 150 170 60 120 C90 180 80 200 20 220 C80 236 110 250 60 300 C120 290 160 300 130 350 C190 330 230 340 210 400 C270 380 330 400 360 420 L520 300 Z', HAIR_SHADE)}
  ${flat('M330 196 C250 176 170 190 100 160 C120 196 110 216 70 230 C130 240 150 260 110 292 C180 280 210 300 176 334 C240 322 280 340 262 374 C310 364 350 380 380 390 L500 300 Z', HAIR)}
  ${line('M340 240 C270 226 200 236 150 220', 4)}${line('M350 300 C290 296 250 296 210 304', 4)}`;
export const punch = `
  <!-- far arm, pulled back -->
  ${shape('M250 470 C190 470 120 520 96 590 L150 640 C190 600 230 580 290 570 Z', COAT_SHADE, 6)}
  ${shape('M84 566 L172 634 L150 676 Q96 664 62 612 Z', SHIRT_SHADE, 6)}
  ${shape('M70 622 C40 640 30 680 52 704 C84 726 128 712 138 676 Z', SKIN_SHADE, 6)}
  <!-- body leaning into the blow -->
  ${shape('M210 470 C230 420 290 392 360 392 L470 420 C500 470 470 540 430 600 L400 740 L120 740 C130 640 170 540 210 470 Z', COAT, 6)}
  ${flat('M214 480 C176 556 142 650 134 736 L176 736 C184 650 210 560 250 496 Z', COAT_LIGHT)}${flat('M420 470 C420 550 380 640 366 736 L398 736 L426 598 C462 540 490 480 470 430 Z', COAT_SHADE)}
  ${shape('M330 440 L372 540 L452 440 Z', SHIRT, 5)}${shape('M372 470 L404 466 L420 540 L390 580 L366 546 Z', HAIR, 5)}
  ${line('M392 580 L352 740', 5)}<circle cx="352" cy="640" r="9" fill="${GOLD}" stroke="${INK}" stroke-width="4"/><circle cx="392" cy="650" r="9" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>
  <!-- head -->
  <g transform="translate(60 -36) rotate(9 330 300) scale(0.86)">${streaming}${shape('M368 500 L350 600 Q400 640 446 590 L432 500 Z', SKIN)}${flat('M369 530 Q400 566 431 534 L436 566 Q400 594 362 562 Z', SKIN_SHADE)}${face}${eye('half')}${flip(eye('half').replaceAll('eye-half', 'eye-half-l'))}${glint('half', 458)}${glint('half', 326)}
    ${line('M300 326 L366 344', 9, `style="stroke:${HAIR_SHADE}"`)}${line('M500 326 L434 344', 9, `style="stroke:${HAIR_SHADE}"`)}
    <path d="M366 456 Q400 450 436 456 L430 500 Q400 512 372 500 Z" fill="#8c2f3d" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path d="M372 460 Q400 455 430 460 L428 472 Q400 468 374 472 Z" fill="#fff"/><path d="M376 498 Q400 482 426 498 Q400 508 376 498 Z" fill="#ef7f7f"/>
    ${frontHair}${hat}</g>
  <!-- capelet and punching arm -->
  ${shape('M250 470 C300 420 380 420 470 440 C500 470 500 520 470 556 C390 580 300 570 236 540 Z', COAT_LIGHT, 6)}
  ${flat('M470 446 C494 474 492 516 466 548 C430 560 390 562 350 558 C410 540 450 500 470 446 Z', COAT)}
  ${line('M246 530 C310 556 390 564 462 542', 3.5, `style="stroke:${GOLD}"`)}
  ${shape('M400 452 C480 392 560 350 640 330 L664 420 C590 450 520 500 450 540 C420 520 400 490 400 452 Z', COAT, 6)}
  ${flat('M446 526 C510 488 588 440 660 412 L664 420 C590 450 520 500 450 540 Z', COAT_SHADE)}${flat('M410 456 C480 400 560 360 636 340 L640 356 C566 378 490 420 430 474 Z', COAT_LIGHT)}
  ${shape('M620 322 L672 306 L704 410 L652 430 Z', SHIRT, 6)}${flat('M640 402 L696 382 L704 410 L652 430 Z', SHIRT_SHADE)}
  ${shape('M676 316 C700 282 760 270 812 280 C836 290 842 330 840 362 C838 400 828 422 800 430 C760 438 716 430 698 404 Z', SKIN, 6)}
  ${flat('M700 400 C740 420 800 420 836 390 C830 416 818 426 800 430 C760 438 716 430 698 404 Z', SKIN_SHADE)}
  ${line('M768 292 C790 306 800 318 836 316', 5)}${line('M770 326 C790 342 806 350 838 350', 5)}${line('M768 362 C786 378 806 384 834 384', 5)}
  ${shape('M716 330 C740 318 772 330 782 356 C786 376 770 388 750 380 C734 372 720 366 708 368 Z', SKIN, 5)}
  <!-- shield -->
  ${shape('M868 60 C960 40 1080 60 1150 110 C1166 300 1140 520 1010 690 C900 640 836 520 838 360 C836 240 844 140 868 60 Z', LEATHER, 7)}
  ${shape('M900 104 C970 90 1060 104 1114 140 C1124 300 1100 480 1006 622 C924 570 880 470 880 356 C878 258 886 176 900 104 Z', '#b9c4cc', 6)}
  ${flat('M1006 100 C1050 106 1090 122 1114 140 C1124 300 1100 480 1006 622 C1040 460 1050 260 1006 100 Z', '#8797a4')}
  ${flat('M912 118 C930 112 950 112 966 112 C930 240 930 420 970 580 C916 520 892 440 892 356 C890 262 898 190 912 118 Z', '#e4ebee')}
  ${shape('M1000 250 L1020 318 L1088 322 L1034 364 L1054 432 L998 392 L944 432 L964 362 L912 320 L980 318 Z', GOLD, 6)}${flat('M1000 250 L1020 318 L1088 322 L1034 364 L1054 432 L998 392 Z', GOLD_SHADE)}
  ${[[884, 84], [1130, 122], [1140, 330], [1090, 520], [1008, 664], [900, 566], [854, 220], [858, 440]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="${GOLD}" stroke="${INK}" stroke-width="4"/>`).join('')}
  <!-- cracks from the blow -->
  ${line('M842 356 L892 330 L906 292 L944 270', 6)}${line('M842 364 L900 384 L930 430', 6)}${line('M892 330 L930 336', 5)}`;

/** A poster for a flat, few-color print: the character in front of a night sky, 1200 by 1600. */
const tree = (x, y, k, fill) => `<g transform="translate(${x} ${y}) scale(${k})">${shape('M0 -300 L60 -180 L34 -186 L92 -80 L52 -88 L120 30 L20 14 L20 70 L-20 70 L-20 14 L-120 30 L-52 -88 L-92 -80 L-34 -186 L-60 -180 Z', fill, 5)}</g>`;
const star = (x, y, r) => `<path d="M${x} ${y - r} L${x + r * 0.22} ${y - r * 0.22} L${x + r} ${y} L${x + r * 0.22} ${y + r * 0.22} L${x} ${y + r} L${x - r * 0.22} ${y + r * 0.22} L${x - r} ${y} L${x - r * 0.22} ${y - r * 0.22} Z" fill="#fff6d8"/>`;
export const poster = `
  <rect width="1200" height="1600" fill="#3f78b5"/>
  <rect width="1200" height="520" fill="#2f5f9c"/>${flat('M0 520 C200 470 420 560 640 510 C840 470 1020 540 1200 500 L1200 700 L0 700 Z', '#3f78b5')}
  <circle cx="640" cy="560" r="430" fill="#ffd873"/><circle cx="640" cy="560" r="430" fill="none" stroke="${INK}" stroke-width="6"/>
  ${flat('M900 220 A430 430 0 0 1 640 990 A470 470 0 0 0 900 220 Z', '#f6a94f')}
  <circle cx="450" cy="380" r="46" fill="#f6bd5a"/><circle cx="380" cy="600" r="70" fill="#f6bd5a"/><circle cx="820" cy="250" r="30" fill="#f6bd5a"/>
  ${[[90, 130, 26], [210, 300, 16], [330, 90, 18], [1090, 150, 28], [990, 80, 14], [1130, 420, 18], [70, 470, 18], [160, 640, 14], [1140, 700, 20]].map((a) => star(...a)).join('')}
  ${flat('M0 880 C160 800 330 830 470 890 C640 800 900 790 1200 900 L1200 1600 L0 1600 Z', '#2a7f86')}${line('M0 880 C160 800 330 830 470 890 C640 800 900 790 1200 900', 6)}
  ${tree(120, 960, 1.05, '#1f5f70')}${tree(270, 1000, 0.75, '#1f5f70')}${tree(1090, 970, 1.15, '#1f5f70')}${tree(950, 1000, 0.7, '#1f5f70')}
  ${flat('M0 1120 C260 1040 480 1090 620 1130 C800 1060 1000 1060 1200 1130 L1200 1600 L0 1600 Z', '#e0664f')}${line('M0 1120 C260 1040 480 1090 620 1130 C800 1060 1000 1060 1200 1130', 6)}
  ${tree(60, 1290, 1.3, '#b3423f')}${tree(1150, 1310, 1.35, '#b3423f')}
  <g transform="translate(20 60) scale(1.45)">${character({ mouth: 'half' })}</g>
  <rect x="22" y="22" width="1156" height="1556" fill="none" stroke="#fff6e6" stroke-width="44"/><rect x="44" y="44" width="1112" height="1512" fill="none" stroke="${INK}" stroke-width="6"/>`;

/** `inner` as an SVG file showing the given box, at `out` pixels per unit. */
export const svg = (inner, { x = 0, y = 0, width, height }, out = 1) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${width} ${height}" width="${Math.round(width * out)}" height="${Math.round(height * out)}">${inner}</svg>`;
