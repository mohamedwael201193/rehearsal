import { createContext, useContext } from 'react';

/*
  What every tab may ask the shell to do.
  host           'web' | 'forge'
  tab            current tab id
  go(tab)        change tab
  explain(id)    open the explanation drawer for one request (null closes it)
  openPublish()  open the publish drawer (owner decisions, space, scope, Publish with proof)
  openPrinter()  open the receipt printer dialog
  openSeed()     go to Jira & Setup with its "create sample issues" panel open
*/
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
