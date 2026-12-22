import {MARKET_ASSETS,CHART_TIMEFRAMES,isExternalMarketDataSource,type LiveMarketAsset,type TimeframeId} from '@/lib/live-market';
import {getAdditionalMarketProviderKeys,getMarketHistoryWithFallback,getMarketQuoteWithFallback} from '@/lib/market-data-service';
import {getServerConfiguration} from '@/lib/config/env';

export type ValidatedMarketAsset=LiveMarketAsset&{supportedTimeframes:TimeframeId[];provider:string};

type CatalogueResult={assets:ValidatedMarketAsset[];updatedAt:string;availableCount:number;unavailableCount:number};

let cache:{expiresAt:number;value:CatalogueResult}|null=null;
let inFlight:Promise<CatalogueResult>|null=null;

async function validateAsset(asset:LiveMarketAsset,providers:ReturnType<typeof getAdditionalMarketProviderKeys>,timeframes:readonly {id:TimeframeId}[]){
	try{
		const quote=await getMarketQuoteWithFallback(asset,providers,{maxWaitMs:2_000});
		if(!quote||quote.isStale||!isExternalMarketDataSource(quote.source))return null;
	}catch{
		return null;
	}
	const supported:TimeframeId[]=[];
	let provider='';
	for(const timeframe of timeframes){
		try{
			const history=await getMarketHistoryWithFallback(asset,timeframe.id,providers);
			if(history.candles.length&&isExternalMarketDataSource(history.source)&&!history.isStale){
				supported.push(timeframe.id);
				provider=provider||history.source;
			}
		}catch{}
	}
	if(!supported.length)return null;
	return {...asset,supportedTimeframes:supported,provider};
}

export async function getValidatedMarketCatalogue(){
	if(cache&&cache.expiresAt>Date.now())return cache.value;
	if(inFlight)return inFlight;
	inFlight=(async()=>{
		const config=getServerConfiguration();
		const providers=getAdditionalMarketProviderKeys(config.marketData);
		const assets=(await Promise.all(MARKET_ASSETS.map(asset=>validateAsset(asset,providers,CHART_TIMEFRAMES)))).filter((asset):asset is ValidatedMarketAsset=>!!asset);
		const value={
			assets,
			updatedAt:new Date().toISOString(),
			availableCount:assets.length,
			unavailableCount:MARKET_ASSETS.length-assets.length,
		};
		cache={expiresAt:Date.now()+5*60_000,value};
		return value;
	})().finally(()=>{inFlight=null});
	return inFlight;
}
