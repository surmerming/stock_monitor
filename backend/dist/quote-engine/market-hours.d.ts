export interface MarketSession {
    market: string;
    isTrading: boolean;
}
export declare function getMarketSessions(now?: Date): MarketSession[];
export declare function getPollingInterval(): number;
