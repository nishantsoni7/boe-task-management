'use client'

// How the money of the PI on screen is written: ₹ unless a screen says otherwise. An export PI's
// screens wrap themselves in the provider, with storedMoney() where the amounts are database rows
// (rupees) and ownMoney() where they are already dollars (Edit PI, version comparisons).

import { createContext, useContext } from 'react'
import { formatInr } from '@/lib/pi/previewView'
import type { MoneyFormat } from '@/lib/pi/usdMoney'

const PiMoney = createContext<MoneyFormat>(formatInr)
export const PiMoneyProvider = PiMoney.Provider
export const usePiMoney = (): MoneyFormat => useContext(PiMoney)
