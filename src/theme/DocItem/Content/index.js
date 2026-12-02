import Content from '@theme-original/DocItem/Content';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import Translate from '@docusaurus/Translate';
import styles from './styles.module.css';

// In a locale other than English, a doc with no file in i18n/<locale>/ shows
// the English text. This notice tells the reader so. It is a <div> with no
// <p>, so the search crawler does not index it as page content.
export default function ContentWrapper(props) {
  const {metadata} = useDoc();
  const {i18n} = useDocusaurusContext();
  const untranslated =
    i18n.currentLocale !== i18n.defaultLocale &&
    !metadata.source.startsWith('@site/i18n/');
  return (
    <>
      {untranslated && (
        <div className={`alert alert--secondary ${styles.notice}`} role="note">
          <Translate
            id="site.docs.untranslatedNotice"
            description="Shown on a doc page that has no translation for the current language">
            This page is not translated yet, so it is shown in English.
          </Translate>
        </div>
      )}
      <Content {...props} />
    </>
  );
}
