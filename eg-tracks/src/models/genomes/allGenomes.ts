import type { GenomeConfig } from "./GenomeConfig";
import HG19 from "./hg19/hg19";
import HG38 from "./hg38/hg38";
import MM10 from "./mm10/mm10";
import MM39 from "./mm39/mm39";
import DAN_RER10 from "./danRer10/danRer10";
import DAN_RER11 from "./danRer11/danRer11";
import DAN_RER7 from "./danRer7/danRer7";
import PANTRO5 from "./panTro5/panTro5";
import PANTRO6 from "./panTro6/panTro6";
import rn4 from "./rn4/rn4";
import RN6 from "./rn6/rn6";
import RN7 from "./rn7/rn7";
import MM9 from "./mm9/mm9";
import BosTau8 from "./bosTau8/bosTau8";
import rheMac2 from "./rheMac2/rheMac2";
import rheMac3 from "./rheMac3/rheMac3";
import rheMac10 from "./rheMac10/rheMac10";
import RheMac8 from "./rheMac8/rheMac8";
import GalGal6 from "./galGal6/galGal6";
import GalGal5 from "./galGal5/galGal5";
import AraTha1 from "./araTha1/araTha1";
import DM6 from "./dm6/dm6";
import CE11 from "./ce11/ce11";
import APLCAL3 from "./aplCal3/aplCal3";
import SACCER3 from "./sacCer3/sacCer3";
import Ebola from "./virus/ebola";
import SARS from "./virus/sars";
import MERS from "./virus/mers";
import hpv16 from "./virus/hpv16";
import nCoV2019 from "./virus/nCoV2019";
import LEPOCU1 from "./lepOcu1/lepOcu1";
import panTro4 from "./panTro4/panTro4";
import gorGor4 from "./gorGor4/gorGor4";
import gorGor3 from "./gorGor3/gorGor3";
import nomLeu3 from "./nomLeu3/nomLeu3";
import papAnu2 from "./papAnu2/papAnu2";
import oryCun2 from "./oryCun2/oryCun2";
import canFam2 from "./canFam2/canFam2";
import canFam3 from "./canFam3/canFam3";
import canFam6 from "./canFam6/canFam6";
import monDom5 from "./monDom5/monDom5";
import calJac3 from "./calJac3/calJac3";
import calJac4 from "./calJac4/calJac4";
import Pfal3D7 from "./pfal3d7/pfal3d7";
import TbruceiTREU927 from "./trypanosome/TbruceiTREU927";
import TbruceiLister427 from "./trypanosome/TbruceiLister427";
import Creinhardtii506 from "./Creinhardtii506/Creinhardtii506";
import CHM13v1_1 from "./t2t-chm13-v1.1/chm13";
import xenTro10 from "./xenTro10/xenTro10";
import b_chiifu_v3 from "./brapa/brara_chiifu_v3.0";
import susScr11 from "./susScr11/susScr11";
import susScr3 from "./susScr3/susScr3";
import oviAri4 from "./oviAri4/oviAri4";
import CHMV2 from "./t2t-chm13-v2.0/chm13v2";
import GRCg7b from "./GRCg7b/GRCg7b";
import GRCg7w from "./GRCg7w/GRCg7w";
import phaw5 from "./phaw5/phaw5";
import mCalJa1_2_pat_X from "./mCalJa1.2.pat.X/mCalJa1.2.pat.X";
import mT2T_Y_v1 from "./mT2T-Y_v1.0/mT2T-Y_v1.0";
import PAN010Mat from "./PAN010Mat/pan010Mat";
import PAN010Pat from "./PAN010Pat/pan010Pat";
import PAN011Mat from "./PAN011Mat/pan011Mat";
import PAN011Pat from "./PAN011Pat/pan011Pat";
import PAN027Mat from "./PAN027Mat/pan027Mat";
import PAN027Pat from "./PAN027Pat/pan027Pat";
import PAN028Mat from "./PAN028Mat/pan028Mat";
import PAN028Pat from "./PAN028Pat/pan028Pat";
import { genomeNameToConfig } from "./genomeRegistry";
export * from "./genomeRegistry";

// Synchronous entry for the package and the GenomeHub export tools.

export const allGenomes = [
  HG38,
  HG19,
  MM39,
  MM10,
  MM9,
  PANTRO6,
  PANTRO5,
  panTro4,
  BosTau8,
  DAN_RER11,
  DAN_RER10,
  DAN_RER7,
  RN6,
  rn4,
  RheMac8,
  rheMac3,
  rheMac2,
  GalGal6,
  GalGal5,
  DM6,
  CE11,
  APLCAL3,
  SACCER3,
  Ebola,
  SARS,
  MERS,
  nCoV2019,
  hpv16,
  LEPOCU1,
  gorGor4,
  gorGor3,
  nomLeu3,
  papAnu2,
  oryCun2,
  canFam3,
  canFam2,
  canFam6,
  monDom5,
  calJac3,
  AraTha1,
  Pfal3D7,
  Creinhardtii506,
  TbruceiTREU927,
  TbruceiLister427,
  CHM13v1_1,
  xenTro10,
  b_chiifu_v3,
  susScr11,
  susScr3,
  oviAri4,
  calJac4,
  rheMac10,
  RN7,
  CHMV2,
  GRCg7b,
  GRCg7w,
  phaw5,
  mCalJa1_2_pat_X,
  mT2T_Y_v1,
  PAN010Mat,
  PAN010Pat,
  PAN011Mat,
  PAN011Pat,
  PAN027Mat,
  PAN027Pat,
  PAN028Mat,
  PAN028Pat,
];

for (const config of allGenomes) {
  const genomeName = config.genome.getName();
  if (genomeNameToConfig[genomeName]) {
    // We need this, because when saving session, we save the genome name.
    throw new Error(
      `Two genomes have the same name ${genomeName}.  Refusing to continue!`,
    );
  }
  // Some legacy JS definitions omit empty public hub collections.
  genomeNameToConfig[genomeName] = config as GenomeConfig;
}
