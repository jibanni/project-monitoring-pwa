import { createContext } from 'react'

// Portaled dropdown menus must close immediately if their containing panel collapses.
export const FilterCollapseContext = createContext(true)
