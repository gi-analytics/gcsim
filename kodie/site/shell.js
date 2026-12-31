// Left icon rail (desktop) or top bar with a drawer (phones), and the light/dark switch.
// Each page calls shell("<page id>", "<page title>") once, before rendering its own content into <main>.
import { installMotion } from "./motion.js";
const icon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const msi = (d, cls = "") => `<svg class="${cls}" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
// Outline / filled pairs (the filled one marks the current page). Material Symbols, Apache 2.0.
const pair = (off, on = off) => msi(off, "off") + msi(on, "on");
const ICONS = {
  board: pair("M240 -200H360V-400Q360 -417 371.5 -428.5Q383 -440 400 -440H560Q577 -440 588.5 -428.5Q600 -417 600 -400V-200H720V-560Q720 -560 720 -560Q720 -560 720 -560L480 -740Q480 -740 480 -740Q480 -740 480 -740L240 -560Q240 -560 240 -560Q240 -560 240 -560ZM160 -200V-560Q160 -579 168.5 -596Q177 -613 192 -624L432 -804Q453 -820 480 -820Q507 -820 528 -804L768 -624Q783 -613 791.5 -596Q800 -579 800 -560V-200Q800 -167 776.5 -143.5Q753 -120 720 -120H560Q543 -120 531.5 -131.5Q520 -143 520 -160V-360Q520 -360 520 -360Q520 -360 520 -360H440Q440 -360 440 -360Q440 -360 440 -360V-160Q440 -143 428.5 -131.5Q417 -120 400 -120H240Q207 -120 183.5 -143.5Q160 -167 160 -200ZM480 -470Q480 -470 480 -470Q480 -470 480 -470Q480 -470 480 -470Q480 -470 480 -470Q480 -470 480 -470Q480 -470 480 -470Z", "M160 -200V-560Q160 -579 168.5 -596Q177 -613 192 -624L432 -804Q453 -820 480 -820Q507 -820 528 -804L768 -624Q783 -613 791.5 -596Q800 -579 800 -560V-200Q800 -167 776.5 -143.5Q753 -120 720 -120H600Q583 -120 571.5 -131.5Q560 -143 560 -160V-360Q560 -377 548.5 -388.5Q537 -400 520 -400H440Q423 -400 411.5 -388.5Q400 -377 400 -360V-160Q400 -143 388.5 -131.5Q377 -120 360 -120H240Q207 -120 183.5 -143.5Q160 -167 160 -200Z"),
  tier: pair("M680 -160Q663 -160 651.5 -171.5Q640 -183 640 -200V-400Q640 -417 651.5 -428.5Q663 -440 680 -440H760Q777 -440 788.5 -428.5Q800 -417 800 -400V-200Q800 -183 788.5 -171.5Q777 -160 760 -160ZM440 -160Q423 -160 411.5 -171.5Q400 -183 400 -200V-760Q400 -777 411.5 -788.5Q423 -800 440 -800H520Q537 -800 548.5 -788.5Q560 -777 560 -760V-200Q560 -183 548.5 -171.5Q537 -160 520 -160ZM200 -160Q183 -160 171.5 -171.5Q160 -183 160 -200V-560Q160 -577 171.5 -588.5Q183 -600 200 -600H280Q297 -600 308.5 -588.5Q320 -577 320 -560V-200Q320 -183 308.5 -171.5Q297 -160 280 -160Z"),
  lab: pair("M200 -120Q149 -120 127.5 -165.5Q106 -211 138 -250L360 -520V-760H320Q303 -760 291.5 -771.5Q280 -783 280 -800Q280 -817 291.5 -828.5Q303 -840 320 -840H640Q657 -840 668.5 -828.5Q680 -817 680 -800Q680 -783 668.5 -771.5Q657 -760 640 -760H600V-520L822 -250Q854 -211 832.5 -165.5Q811 -120 760 -120ZM200 -200H760L520 -492V-760H440V-492ZM480 -480Z", "M200 -120Q149 -120 127.5 -165.5Q106 -211 138 -250L360 -520V-760H320Q303 -760 291.5 -771.5Q280 -783 280 -800Q280 -817 291.5 -828.5Q303 -840 320 -840H640Q657 -840 668.5 -828.5Q680 -817 680 -800Q680 -783 668.5 -771.5Q657 -760 640 -760H600V-520L822 -250Q854 -211 832.5 -165.5Q811 -120 760 -120Z"),
  submit: msi("M440 -446 404 -411Q393 -400 376.5 -400Q360 -400 348 -412Q337 -423 337 -440Q337 -457 348 -468L452 -572Q464 -584 480 -584Q496 -584 508 -572L612 -468Q623 -457 623.5 -440.5Q624 -424 612 -412Q601 -401 584.5 -400.5Q568 -400 556 -411L520 -446V-240Q520 -240 520 -240Q520 -240 520 -240H740Q782 -240 811 -269Q840 -298 840 -340Q840 -382 811 -411Q782 -440 740 -440H680V-520Q680 -603 621.5 -661.5Q563 -720 480 -720Q397 -720 338.5 -661.5Q280 -603 280 -520H260Q202 -520 161 -479Q120 -438 120 -380Q120 -322 161 -281Q202 -240 260 -240H320Q337 -240 348.5 -228.5Q360 -217 360 -200Q360 -183 348.5 -171.5Q337 -160 320 -160H260Q169 -160 104.5 -223Q40 -286 40 -377Q40 -455 87 -516Q134 -577 210 -594Q235 -686 310 -743Q385 -800 480 -800Q597 -800 678.5 -718.5Q760 -637 760 -520Q829 -512 874.5 -460.5Q920 -409 920 -340Q920 -265 867.5 -212.5Q815 -160 740 -160H520Q487 -160 463.5 -183.5Q440 -207 440 -240ZM480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Q480 -440 480 -440Z"),
  docs: pair("M260 -320Q307 -320 351.5 -309.5Q396 -299 440 -278V-672Q399 -696 353 -708Q307 -720 260 -720Q224 -720 188.5 -713Q153 -706 120 -692Q120 -692 120 -692Q120 -692 120 -692V-296Q120 -296 120 -296Q120 -296 120 -296Q155 -308 189.5 -314Q224 -320 260 -320ZM520 -278Q564 -299 608.5 -309.5Q653 -320 700 -320Q736 -320 770.5 -314Q805 -308 840 -296Q840 -296 840 -296Q840 -296 840 -296V-692Q840 -692 840 -692Q840 -692 840 -692Q807 -706 771.5 -713Q736 -720 700 -720Q653 -720 607 -708Q561 -696 520 -672ZM430 -194Q391 -217 348 -228.5Q305 -240 260 -240Q218 -240 177.5 -229Q137 -218 100 -198Q79 -187 59.5 -199Q40 -211 40 -234V-716Q40 -727 45.5 -737Q51 -747 62 -752Q108 -776 158 -788Q208 -800 260 -800Q318 -800 373.5 -785Q429 -770 480 -740Q531 -770 586.5 -785Q642 -800 700 -800Q752 -800 802 -788Q852 -776 898 -752Q909 -747 914.5 -737Q920 -727 920 -716V-234Q920 -211 900.5 -199Q881 -187 860 -198Q823 -218 782.5 -229Q742 -240 700 -240Q655 -240 612 -228.5Q569 -217 530 -194Q519 -188 506.5 -184.5Q494 -181 480 -181Q466 -181 453.5 -184.5Q441 -188 430 -194ZM280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494Q280 -494 280 -494ZM560 -609Q560 -618 566.5 -627.5Q573 -637 581 -640Q610 -650 639 -655Q668 -660 700 -660Q720 -660 739.5 -657.5Q759 -655 778 -651Q787 -649 793.5 -641Q800 -633 800 -623Q800 -606 789 -598Q778 -590 761 -594Q747 -597 731.5 -598.5Q716 -600 700 -600Q674 -600 649 -595Q624 -590 601 -582Q583 -575 571.5 -583Q560 -591 560 -609ZM560 -389Q560 -398 566.5 -407.5Q573 -417 581 -420Q610 -430 639 -435Q668 -440 700 -440Q720 -440 739.5 -437.5Q759 -435 778 -431Q787 -429 793.5 -421Q800 -413 800 -403Q800 -386 789 -378Q778 -370 761 -374Q747 -377 731.5 -378.5Q716 -380 700 -380Q674 -380 649 -375.5Q624 -371 601 -363Q583 -356 571.5 -363.5Q560 -371 560 -389ZM560 -499Q560 -508 566.5 -517.5Q573 -527 581 -530Q610 -540 639 -545Q668 -550 700 -550Q720 -550 739.5 -547.5Q759 -545 778 -541Q787 -539 793.5 -531Q800 -523 800 -513Q800 -496 789 -488Q778 -480 761 -484Q747 -487 731.5 -488.5Q716 -490 700 -490Q674 -490 649 -485Q624 -480 601 -472Q583 -465 571.5 -473Q560 -481 560 -499Z", "M520 -278Q564 -299 608.5 -309.5Q653 -320 700 -320Q736 -320 770.5 -314Q805 -308 840 -296Q840 -296 840 -296Q840 -296 840 -296V-692Q840 -692 840 -692Q840 -692 840 -692Q807 -706 771.5 -713Q736 -720 700 -720Q653 -720 607 -708Q561 -696 520 -672ZM430 -194Q391 -217 348 -228.5Q305 -240 260 -240Q218 -240 177.5 -229Q137 -218 100 -198Q79 -187 59.5 -199Q40 -211 40 -234V-716Q40 -727 45.5 -737Q51 -747 62 -752Q108 -776 158 -788Q208 -800 260 -800Q318 -800 373.5 -785Q429 -770 480 -740Q531 -770 586.5 -785Q642 -800 700 -800Q752 -800 802 -788Q852 -776 898 -752Q909 -747 914.5 -737Q920 -727 920 -716V-234Q920 -211 900.5 -199Q881 -187 860 -198Q823 -218 782.5 -229Q742 -240 700 -240Q655 -240 612 -228.5Q569 -217 530 -194Q519 -188 506.5 -184.5Q494 -181 480 -181Q466 -181 453.5 -184.5Q441 -188 430 -194ZM560 -609Q560 -618 566.5 -627.5Q573 -637 581 -640Q610 -650 639 -655Q668 -660 700 -660Q720 -660 739.5 -657.5Q759 -655 778 -651Q787 -649 793.5 -641Q800 -633 800 -623Q800 -606 789 -598Q778 -590 761 -594Q747 -597 731.5 -598.5Q716 -600 700 -600Q674 -600 649 -595Q624 -590 601 -582Q583 -575 571.5 -583Q560 -591 560 -609ZM560 -389Q560 -398 566.5 -407.5Q573 -417 581 -420Q610 -430 639 -435Q668 -440 700 -440Q720 -440 739.5 -437.5Q759 -435 778 -431Q787 -429 793.5 -421Q800 -413 800 -403Q800 -386 789 -378Q778 -370 761 -374Q747 -377 731.5 -378.5Q716 -380 700 -380Q674 -380 649 -375.5Q624 -371 601 -363Q583 -356 571.5 -363.5Q560 -371 560 -389ZM560 -499Q560 -508 566.5 -517.5Q573 -527 581 -530Q610 -540 639 -545Q668 -550 700 -550Q720 -550 739.5 -547.5Q759 -545 778 -541Q787 -539 793.5 -531Q800 -523 800 -513Q800 -496 789 -488Q778 -480 761 -484Q747 -487 731.5 -488.5Q716 -490 700 -490Q674 -490 649 -485Q624 -480 601 -472Q583 -465 571.5 -473Q560 -481 560 -499Z"),
  wiki: pair("M520 -320V-480Q520 -497 508.5 -508.5Q497 -520 480 -520Q463 -520 451.5 -508.5Q440 -497 440 -480V-320Q440 -303 451.5 -291.5Q463 -280 480 -280Q497 -280 508.5 -291.5Q520 -303 520 -320ZM520 -640Q520 -657 508.5 -668.5Q497 -680 480 -680Q463 -680 451.5 -668.5Q440 -657 440 -640Q440 -623 451.5 -611.5Q463 -600 480 -600Q497 -600 508.5 -611.5Q520 -623 520 -640ZM480 -80Q397 -80 324 -111.5Q251 -143 197 -197Q143 -251 111.5 -324Q80 -397 80 -480Q80 -563 111.5 -636Q143 -709 197 -763Q251 -817 324 -848.5Q397 -880 480 -880Q563 -880 636 -848.5Q709 -817 763 -763Q817 -709 848.5 -636Q880 -563 880 -480Q880 -397 848.5 -324Q817 -251 763 -197Q709 -143 636 -111.5Q563 -80 480 -80ZM480 -160Q614 -160 707 -253Q800 -346 800 -480Q800 -614 707 -707Q614 -800 480 -800Q346 -800 253 -707Q160 -614 160 -480Q160 -346 253 -253Q346 -160 480 -160ZM480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Z", "M520 -320V-480Q520 -497 508.5 -508.5Q497 -520 480 -520Q463 -520 451.5 -508.5Q440 -497 440 -480V-320Q440 -303 451.5 -291.5Q463 -280 480 -280Q497 -280 508.5 -291.5Q520 -303 520 -320ZM520 -640Q520 -657 508.5 -668.5Q497 -680 480 -680Q463 -680 451.5 -668.5Q440 -657 440 -640Q440 -623 451.5 -611.5Q463 -600 480 -600Q497 -600 508.5 -611.5Q520 -623 520 -640ZM480 -80Q397 -80 324 -111.5Q251 -143 197 -197Q143 -251 111.5 -324Q80 -397 80 -480Q80 -563 111.5 -636Q143 -709 197 -763Q251 -817 324 -848.5Q397 -880 480 -880Q563 -880 636 -848.5Q709 -817 763 -763Q817 -709 848.5 -636Q880 -563 880 -480Q880 -397 848.5 -324Q817 -251 763 -197Q709 -143 636 -111.5Q563 -80 480 -80Z"),
  endgame: pair("m422-232 207-248H469l29-227-185 267h139l-30 208Zm-62-128H236q-24 0-35.5-21.5T203-423l299-430q10-14 26-19.5t33 .5q17 6 25 21t6 32l-32 259h155q26 0 36.5 23t-6.5 43L416-100q-11 13-27 17t-31-3q-15-7-23.5-21.5T328-139l32-221Zm111-110Z", "M360-360H236q-24 0-35.5-21.5T203-423l299-430q10-14 26-19.5t33 .5q17 6 25 21t6 32l-32 259h155q26 0 36.5 23t-6.5 43L416-100q-11 13-27 17t-31-3q-15-7-23.5-21.5T328-139l32-221Z"),
  about: pair("M513.5-254.5Q528-269 528-290t-14.5-35.5Q499-340 478-340t-35.5 14.5Q428-311 428-290t14.5 35.5Q457-240 478-240t35.5-14.5ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Zm4-172q25 0 43.5 16t18.5 40q0 22-13.5 39T502-525q-23 20-40.5 44T444-427q0 14 10.5 23.5T479-394q15 0 25.5-10t13.5-25q4-21 18-37.5t30-31.5q23-22 39.5-48t16.5-58q0-51-41.5-83.5T484-720q-38 0-72.5 16T359-655q-7 12-4.5 25.5T368-609q14 8 29 5t25-17q11-15 27.5-23t34.5-8Z", "M513.5-254.5Q528-269 528-290t-14.5-35.5Q499-340 478-340t-35.5 14.5Q428-311 428-290t14.5 35.5Q457-240 478-240t35.5-14.5ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm4-572q25 0 43.5 16t18.5 40q0 22-13.5 39T502-525q-23 20-40.5 44T444-427q0 14 10.5 23.5T479-394q15 0 25.5-10t13.5-25q4-21 18-37.5t30-31.5q23-22 39.5-48t16.5-58q0-51-41.5-83.5T484-720q-38 0-72.5 16T359-655q-7 12-4.5 25.5T368-609q14 8 29 5t25-17q11-15 27.5-23t34.5-8Z"),
  discord: `<svg aria-hidden="true" viewBox="0 0 127.14 96.36" fill="currentColor"><path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,52.84,122.09,29.11,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z"/></svg>`,
  dark: msi("M480 -120Q329 -120 224.5 -224.5Q120 -329 120 -480Q120 -618 210 -719.5Q300 -821 440 -838Q453 -840 463 -834.5Q473 -829 479 -820Q485 -811 485.5 -799Q486 -787 478 -776Q461 -750 452.5 -721Q444 -692 444 -660Q444 -570 507 -507Q570 -444 660 -444Q691 -444 721.5 -453Q752 -462 776 -478Q787 -485 798.5 -484.5Q810 -484 819 -479Q829 -474 834.5 -464Q840 -454 838 -440Q824 -302 720.5 -211Q617 -120 480 -120ZM480 -200Q568 -200 638 -248.5Q708 -297 740 -375Q720 -370 700 -367Q680 -364 660 -364Q537 -364 450.5 -450.5Q364 -537 364 -660Q364 -680 367 -700Q370 -720 375 -740Q297 -708 248.5 -638Q200 -568 200 -480Q200 -364 282 -282Q364 -200 480 -200ZM470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Q470 -470 470 -470Z"),
  light: msi("M480 -360Q530 -360 565 -395Q600 -430 600 -480Q600 -530 565 -565Q530 -600 480 -600Q430 -600 395 -565Q360 -530 360 -480Q360 -430 395 -395Q430 -360 480 -360ZM480 -280Q397 -280 338.5 -338.5Q280 -397 280 -480Q280 -563 338.5 -621.5Q397 -680 480 -680Q563 -680 621.5 -621.5Q680 -563 680 -480Q680 -397 621.5 -338.5Q563 -280 480 -280ZM80 -440Q63 -440 51.5 -451.5Q40 -463 40 -480Q40 -497 51.5 -508.5Q63 -520 80 -520H160Q177 -520 188.5 -508.5Q200 -497 200 -480Q200 -463 188.5 -451.5Q177 -440 160 -440ZM800 -440Q783 -440 771.5 -451.5Q760 -463 760 -480Q760 -497 771.5 -508.5Q783 -520 800 -520H880Q897 -520 908.5 -508.5Q920 -497 920 -480Q920 -463 908.5 -451.5Q897 -440 880 -440ZM440 -800V-880Q440 -897 451.5 -908.5Q463 -920 480 -920Q497 -920 508.5 -908.5Q520 -897 520 -880V-800Q520 -783 508.5 -771.5Q497 -760 480 -760Q463 -760 451.5 -771.5Q440 -783 440 -800ZM440 -80V-160Q440 -177 451.5 -188.5Q463 -200 480 -200Q497 -200 508.5 -188.5Q520 -177 520 -160V-80Q520 -63 508.5 -51.5Q497 -40 480 -40Q463 -40 451.5 -51.5Q440 -63 440 -80ZM226 -678 183 -720Q171 -731 171.5 -748Q172 -765 183 -777Q195 -789 212 -789Q229 -789 240 -777L282 -734Q293 -722 293 -706Q293 -690 282 -678Q271 -666 254.5 -666.5Q238 -667 226 -678ZM720 -183 678 -226Q667 -238 667 -254.5Q667 -271 678 -282Q689 -294 705.5 -293.5Q722 -293 734 -282L777 -240Q789 -229 788.5 -212Q788 -195 777 -183Q765 -171 748 -171Q731 -171 720 -183ZM678 -678Q666 -689 666.5 -705.5Q667 -722 678 -734L720 -777Q731 -789 748 -788.5Q765 -788 777 -777Q789 -765 789 -748Q789 -731 777 -720L734 -678Q722 -667 706 -667Q690 -667 678 -678ZM183 -183Q171 -195 171 -212Q171 -229 183 -240L226 -282Q238 -293 254.5 -293Q271 -293 282 -282Q294 -271 293.5 -254.5Q293 -238 282 -226L240 -183Q229 -171 212 -171.5Q195 -172 183 -183ZM480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Q480 -480 480 -480Z"),
  menu: icon('<path d="M4 7h16M4 12h16M4 17h16"/>'),
};
const NAV = [
  { id: "submit", tip: "Submit Sim" }, // opens a dialog on the current page
  { id: "board", href: "index.html", tip: "Leaderboard" },
  { id: "tier", href: "tierlist.html", tip: "Tier List" },
  { id: "wiki", href: "wiki/characters", tip: "Wiki" },
  { id: "endgame", href: "endgame", tip: "Endgame" },
  { id: "lab", href: "tc.html", tip: "Loadout Lab" },
  { id: "docs", href: "standards.html", tip: "Standards" },
  { id: "about", href: "about.html", tip: "About" },
];

function storedTheme() {
  try { return localStorage.getItem("theme"); } catch { return null; }
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  showTheme();
  try { localStorage.setItem("theme", t); } catch { /* storage blocked: theme just isn't remembered */ }
}
const initial = storedTheme();
if (initial) document.documentElement.dataset.theme = initial;
const themeNow = () => document.documentElement.dataset.theme ?? "dark";
/** The button names and shows the mode it switches to; phones colour their address bar like the menu. */
function showTheme() {
  const next = themeNow() === "dark" ? "light" : "dark", b = document.getElementById("theme");
  b.setAttribute("aria-label", `Switch to ${next} mode`);
  b.querySelector(".rail-icon").innerHTML = ICONS[next];
  b.querySelector(".rail-label").textContent = `${next} mode`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next === "light" ? "#0D1117" : "#FFFFFF");
}

// Same switcher as zzz.analytics.moe and azur.analytics.moe.
const SITES = [
  ["Zenless Zone Zero", "zzz.analytics.moe", "zzz"],
  ["Genshin Impact", "gi.analytics.moe", "gi"],
  ["Azur Promilia", "azur.analytics.moe", "azur"],
];
const SWITCH = `<div class="site-switch">
  <button type="button" class="site-switch-btn" id="site-switch-btn" popovertarget="site-switch-menu" aria-label="Switch site" aria-expanded="false">${SITES.map(([, , c]) => `<span class="site-switch-dot sw-${c}${c === "gi" ? " is-current" : ""}"></span>`).join("")}</button>
  <div class="site-switch-menu" id="site-switch-menu" popover>
    <a class="site-switch-item" href="https://analytics.moe/"><span><strong>Home</strong><small>analytics.moe</small></span></a>
    ${SITES.map(([name, host, c]) => `<a class="site-switch-item${c === "gi" ? " is-current" : ""}" href="${c === "gi" ? "index.html" : `https://${host}/`}"${c === "gi" ? ' aria-current="true"' : ""}><i class="site-switch-dot sw-${c}"></i><span><strong>${name}</strong><small>${host}</small></span></a>`).join("")}
  </div>
</div>`;

// Footer on every page: gcsim credit, AGPL source link, trademark disclaimer, Privacy / Terms.
const FOOTER = `<footer class="sitefoot">
  <div><b>GI Analytics</b><a href="https://analytics.moe/">analytics.moe</a></div>
  <nav aria-label="Site">${NAV.filter((n) => n.href).flatMap((n) => (n.id === "wiki" ? ["Characters", "Weapons", "Artifacts", "Enemies"].map((t) => [`wiki/${t.toLowerCase()}`, t]) : [[n.href, n.tip]])).map(([href, t]) => `<a href="${href}">${t}</a>`).join("")}</nav>
  <nav aria-label="Legal"><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><a href="mailto:hello@analytics.moe">hello@analytics.moe</a></nav>
  <p>Simulated with a fork of <a href="https://github.com/genshinsim/gcsim">gcsim</a> (AGPLv3), <a href="https://github.com/gi-analytics/gcsim">source code</a>.
    © 2026 GI Analytics. A fan-made site, not affiliated with or endorsed by HoYoverse.
    Genshin Impact and its characters, names and artwork are trademarks and copyright of COGNOSPHERE PTE. LTD.</p>
</footer>`;

const LOGO = `<svg class="bloom" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><g fill="currentColor"><path transform="rotate(0 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(72 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(144 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(216 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/><path transform="rotate(288 12 12)" d="M12 11.2C9.6 9.4 8.6 6.6 9.6 4.2c.6-1.4 1.6-1.9 2.4-1.2.8-.7 1.8-.2 2.4 1.2 1 2.4 0 5.2-2.4 7Z"/></g><circle cx="12" cy="12" r="1.6" fill="var(--bg-nav)"/></svg>`;

// For pages that change without a reload (wiki.js).
export function setPage(page, title) {
  for (const a of document.querySelectorAll(".rail a.rail-item[data-page]")) a.toggleAttribute("aria-current", false), a.dataset.page === page && a.setAttribute("aria-current", "page");
  document.querySelector(".topbar .page").textContent = document.querySelector("h1").textContent = title;
}

/** Opens or closes the phone menu. */
export function menu(open) {
  document.body.classList.toggle("nav-open", open);
  const b = document.getElementById("menu");
  b.setAttribute("aria-expanded", String(open));
  b.setAttribute("aria-label", open ? "Close menu" : "Menu");
}

export function shell(page, title) {
  installMotion();
  const item = (tag, attrs, icon, label) => `<${tag} class="rail-item" ${attrs}><span class="rail-icon">${icon}</span><span class="rail-label">${label}</span></${tag}>`;
  const links = NAV.map((n) => !n.href ? item("button", 'type="button" id="submitrun"', ICONS[n.id], n.tip) : item("a", `href="${n.href}" data-page="${n.id}"${n.id === page ? ' aria-current="page"' : ""}`, ICONS[n.id], n.tip)).join("");
  document.body.insertAdjacentHTML("afterbegin", `
    <nav class="rail" aria-label="Site">
      ${SWITCH}
      <a class="rail-brand" href="index.html"><span class="logo">${LOGO}</span><span class="rail-label">gi analytics</span></a>${links}<div class="spacer"></div>
      ${item("button", 'type="button" id="theme"', "", "")}
      ${item("a", 'href="https://discord.gg/Tsx2CYGzna" target="_blank" rel="noopener noreferrer" data-discord', ICONS.discord, "Discord")}
    </nav>
    <div class="topbar"><button id="menu" aria-label="Menu" aria-expanded="false">${ICONS.menu}</button>
      <span class="logo">${LOGO}</span><span class="page">${title}</span></div><div class="scrim"></div>`);
  if (!document.querySelector("h1")) document.querySelector(".shell-main").insertAdjacentHTML("afterbegin", `<h1 class="sr">${title}</h1>`);
  document.querySelector(".shell-main")?.insertAdjacentHTML("afterend", FOOTER);
  showTheme();
  document.getElementById("theme").onclick = () => setTheme(themeNow() === "dark" ? "light" : "dark");
  document.getElementById("submitrun").onclick = async () => {
    menu(false);
    (await import("./submit.js")).openSubmit();
  };
  const sw = document.getElementById("site-switch-btn"), swMenu = document.getElementById("site-switch-menu");
  swMenu.addEventListener("beforetoggle", (e) => {
    if (e.newState !== "open") return;
    const r = sw.getBoundingClientRect();
    swMenu.style.top = `${Math.round(r.bottom + 6)}px`;
    swMenu.style.left = `${Math.round(Math.max(8, r.left))}px`;
  });
  swMenu.addEventListener("toggle", (e) => sw.setAttribute("aria-expanded", String(e.newState === "open")));
  document.getElementById("menu").onclick = (e) => { e.stopPropagation(); menu(!document.body.classList.contains("nav-open")); };
  document.addEventListener("click", (e) => { if (!e.target.closest(".rail")) menu(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("nav-open")) { menu(false); document.getElementById("menu").focus(); } });
}
