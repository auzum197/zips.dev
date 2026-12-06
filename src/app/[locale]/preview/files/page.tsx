import * as page from "@/app/preview/files/page";
import { localized } from "@/i18n/localized";
const l = localized(page);
export const dynamicParams = false;
export const generateStaticParams = l.generateStaticParams;
export const generateMetadata = l.generateMetadata;
export default l.Page;
